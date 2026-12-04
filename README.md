# Nova S Pro Drill Control

A pretty web client for the Nova S Pro table tennis robot. 
This tool can be used as a replacement for the original app, removing the requirements for server connectivity and user login.

| Main | Editor | Countdown |
| :---: | :---: | :---: |
| <img src="./images/main.png" width="300"> | <img src="./images/editor.png" width="300"> | <img src="./images/countdown.png" width="300"> |

## Usage

**Online/Offline:**

  * Visit: [https://olanga.github.io/nova/](https://olanga.github.io/nova/)
  * Self hosting: https is required

**Install as app (PWA):**

  * The page can be installed like an app and also opens without an internet connection (Bluetooth to the robot still works offline).
  * **Android / Chrome:** menu ⋮ → *Install app* (or *Add to Home screen*).
  * **Desktop Chrome / Edge:** install icon in the address bar.
  * **iPhone / iPad (Bluefy):** use the browser's *Add to Home Screen* function if it offers one, otherwise just keep the page as a bookmark.
  * When online the newest version is always loaded; the saved copy is only used when there is no connection.

**Local:**

  * Download repository files and host locally (e.g., `python3 -m http.server`).

**Docker:**

  * visit https://github.com/elton-bt/nova

**Requirements:**

  * **Android / desktop:** Chrome, Cromite or any other Chromium-based browser.
  * **iPhone / iPad:** Only with [Bluefy](https://apps.apple.com/app/id1492822055) browser.

## Features

**General**

  * **Fully customizable drills** Add and remove drills and balls. Share, export and import settings.
  * **Data Persistence:** Settings and drills saved to browser local storage.
  * **Themes:** 4 options, including dark mode.
  * **Statistics:** accumulated counters at the bottom of the main screen: total balls, drills and training time (with thousands separators). Can be reset in the menu.
  * **Session summary:** after disconnecting from the robot a summary shows the balls, drills and time of that session.
  * **Start countdown:** Set the countdown before a drill starts (0-5 seconds) in the menu. At 0 the drill starts immediately.
  * **Screen stays on:** The screen is kept awake while a drill is running (if the browser supports it).
  * **Works offline:** installable as PWA, see above.<br>


**Drill Management**

  * **Edit & Create:** Modify pre-programmed drills or create custom ones (Groups A, B, C).
  * **Sharing:** Import/export via CSV or share online specific drills using codes.
  * **Randomization:** Randomize ball sequences or configure multiple variants of a single ball.
  * **Scatter:** Randomize drop point (DP) of a single ball. Configured DP +/- scatter value.
  * **Drag-and-Drop Management:** Easily reorder drill sequences or move drills between categories using drag-and-drop.
  * **Controls:** Set drill duration (time or repetitions), pause/stop, and countdown timers.
  * **Tap to skip:** Starting countdown timer can be skipped by tapping on it.<br>


**Editor Tools**

  * **Drill Editor:** Long-press drill button to access. Supports deletion, "save as", and testing entire sequences (the test drill plays in a loop until you press STOP).
  * **Ball Editor:** Add/remove balls, adjust sequence, rename drills, and test single balls without saving.

## Custom Drills (CSV)

Drills can be imported via CSV. Each category (A, B, C) holds 100 drills; each drill holds 20 balls. Variant balls (pseudo-randomness) share the same ball number.

**CSV Format:** `Set;Ball;Name;Speed;Spin;Type;Height;Drop;BPM;Reps`

**Example:**

```csv
A;1;Drill A2;7.5;5;top;50;-5;60;1
A;2;Drill A2;7.5;5;back;50;-5;30;1
B;1;Drill B1;7.5;5;top;50;-5;60;1
B;1;Drill B1;7.5;5;back;50;5;60;1
```

## Technical Parameters

| Parameter | Description | Range | Step |
| :--- | :--- | :--- | :--- |
| **Spin type** |top/back | - | - |
| **Speed** | ball speed | 0 - 10 | 0.5 |
| **Spin** | ball spin | 0 - 10 | 0.5 |
| **Height** | Ball height | -50 (down) to 100 (up) | 1 |
| **Drop** | Drop point | -10 (left) to 10 (right) | 0.5 |
| **bpm** | balls/minute | 30 - 90 | 1 |
| **Reps** | Repetitions | 1 - 200 | 1 |


## Credits & Support

Additional informations: [Wiki](https://github.com/olanga/nova/wiki/General-information)

Spinsight measurements: [Wiki](https://github.com/olanga/nova/wiki/Spinsight-measurements-with-Nova-S-Pro)

Based on findings by [smee](https://github.com/smee/nova-s-custom-drills) and plunder.

PWA version 2.3a created by [Griizly](https://griizly.github.io/nova/). Offline/install support (service worker, icons) added in 2.4.1.

Screen Wake Lock based on a pull request by [elton-bt](https://github.com/elton-bt). iOS/Bluefy support based on a pull request by [Martijn Zuidweg](https://github.com/mzuidweg).

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/E1E21PUFEQ)


