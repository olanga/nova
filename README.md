# Nova Drill Control 3

A pretty web client for the Nova S Pro table tennis robot.
This tool can be used as a replacement for the original app, removing the requirements for server connectivity and user login.

**Version 3 is a complete rework:** drills now live in **collections** that you can create, rename, reorder, share and back up, a live **session card** shows your training while you are connected, and the **statistics** show your training time per week and month.

| Home | Collection | Drill editor |
| :---: | :---: | :---: |
| <img src="./images/home-connected.png" width="250"> | <img src="./images/collection-own.png" width="250"> | <img src="./images/editor.png" width="250"> |

## Usage

**Online/Offline:**

  * Visit: [https://olanga.github.io/nova/](https://olanga.github.io/nova/)
  * Self hosting (https is required)

**Install as app (PWA):**

  * The page can be installed like an app and also opens without an internet connection (Bluetooth to the robot works offline too).
  * **Android / Chrome:** menu ⋮ → *Install app* (or *Add to Home screen*). **Desktop Chrome / Edge:** install icon in the address bar.
  * When online the newest version is always loaded; the saved copy is only used when there is no connection.

**Docker:**

  * visit https://github.com/elton-bt/nova

**Docker:**

  Pre-built images are available on the GitHub Container Registry:

  ```bash
  docker run -d -p 8080:80 ghcr.io/olanga/nova:latest
  ```

  Or build locally:

  ```bash
  docker build -t nova .
  docker run -d -p 8080:80 nova
  ```
  Then open `http://localhost:8080` in your browser.

**Requirements:**

  * **Android / desktop:** Chrome, Cromite or any other Chromium-based browser.
  * **iPhone / iPad:** Only with [Bluefy](https://apps.apple.com/app/id1492822055) browser.

**Upgrading from version 2:** nothing to do. On the first start your v2 drills (Custom A/B/C, edited Basic/Combined/Complex drills), statistics, theme and countdown are copied into version 3. Your v2 data is only read, never deleted.

## Walkthrough

### 1. Home: connect and pick a collection

Press **Connect to Nova S Pro** and choose the robot in the Bluetooth list. **Last played drills** (see below) and the three Nova collections **Basic**, **Combined** and **Complex** are always there, followed by **Imported drills** and your own collections (up to 50). The number on each row is the drill count. Tap a collection to open it, drag the handle on the right to reorder (Last played drills always stays on top), and use **New collection** to add one. The totals at the bottom (balls, drills, training time) are kept across sessions.

| Disconnected | Connected |
| :---: | :---: |
| <img src="./images/home.png" width="250"> | <img src="./images/home-connected.png" width="250"> |

### 2. Session card and training goal

While you are connected, a **This session** card shows the balls, drills and **real training time** of the current session (the clock only runs while a drill is actually running, not during the countdown, pauses or test mode). The card disappears when you disconnect or the Bluetooth connection drops.

Optionally set a **session goal** in the Settings (minutes, 0 = no goal). A progress bar fills up, and when the goal is reached the Training tile turns green and a **signal tone** plays (plus a short vibration on Android), even in the middle of a drill. The drill is not stopped.

| Goal reached | Session summary |
| :---: | :---: |
| <img src="./images/goal-reached.png" width="250"> | <img src="./images/summary.png" width="250"> |

When you disconnect, a **Session Summary** shows drills, balls and training time of that session.

### 3. Inside a collection

Tap a drill to start it. Every collection remembers its own settings:

  * **Reps** (count): how many times the drill is repeated, or **Time**: how long the drill runs, in seconds.
  * **Pause** between repetitions, in seconds. With **0** the repetitions follow each other **without any gap** (see "Running a drill").
  * **Difficulty level** 1-3 (Nova collections only): each Nova drill comes in three versions.

| Nova collection: level 2, Reps | Own collection: Time |
| :---: | :---: |
| <img src="./images/collection-nova.png" width="250"> | <img src="./images/collection-own.png" width="250"> |

  * The **number on the left** of a drill is the number of balls the robot plays (active balls of the selected level; variants do not count). A drill can have at most 9 active balls.
  * **R** marks a drill with **random order**: the balls are shuffled for every repetition.
  * The drill you played **last** has an orange frame and dot.
  * **Long press** a drill to open the drill editor.
  * **Drag** the ≡ handle on the right of a drill to reorder drills.
  * **Swipe left** to delete a drill (asks for confirmation). Nova drills cannot be deleted.
  * **Pencil / tap on the name** renames your own collections and drills.
  * The **share button** (top right) exports the whole collection, see "Share and back up".

#### Last played drills

<img src="./images/collection-recent.png" width="250">

A built-in collection with the drills you played last, **newest on top** (20 by default, 5 to 50 in the Settings). It always stays on top of the home screen and cannot be moved, renamed or deleted. If you don't need it, set **Last played drills** to **Off** in the Settings: the collection is hidden and nothing is recorded (switch it on again and the old list is back).

  * A drill counts as played once the robot has thrown its first ball. Test drill and Test ball in the editor do not count. Playing a drill again moves it back to the top.
  * The second line shows the collection the drill comes from and when you played it. Nova drills show their **level** (L1-L3) and are played at that level; the same Nova drill at two levels has two entries.
  * The order cannot be changed and drills cannot be removed here. **Settings > Clear last played drills** empties the whole list.
  * **Long press** a drill to edit it: changes go to the drill in its own collection. A drill you delete or rename there disappears from / is renamed in this list too.
  * Count, Time and Pause work as in every collection. The list is not part of the CSV backup.

### 4. Running a drill

After the start countdown (0-5 seconds, tap it to skip) the drill runs. You can **pause** and **stop** at any time. **Pause** uses the robot's own pause: after **Resume** the drill continues exactly where it stopped. The screen is kept awake while a drill is running (if the browser supports it).

With **pause 0**, every drill plays **without any gap between repetitions**: the robot repeats the sequence itself. For random order, variants and scatter the app gives the robot the balls of the next repetition while it is still playing, so every repetition is still different. With a pause above 0, the app sends one repetition at a time. The ball count in the statistics comes from the robot, so it shows the balls really thrown.

| Countdown | Running |
| :---: | :---: |
| <img src="./images/countdown.png" width="250"> | <img src="./images/running.png" width="250"> |

### 5. Drill editor

Long press a drill to edit it. Each drill is a sequence of balls:

  * **Up to 9 active balls** per drill: the robot does not play more (tested: with 10 balls it plays only 8 or 9, with 11 or more it refuses the drill or loses the connection). Switched-off balls and variants do not count. The editor stops adding balls at 9, and a drill with more than 9 active balls (for example from an older CSV file) cannot be started until you delete or switch off balls.
  * **Speed, spin, height, drop point, BPM and reps** for every ball, with the rotation **top** or **back**.
  * **Scatter:** randomizes the drop point of a ball by +/- the scatter value.
  * **+ Variant:** adds a second version of a ball. Each time the drill repeats, one of the variants of that ball is picked at random.
  * **Random** (switch at the top): shuffles the order of the balls in every repetition. Drills with Random on are marked with an **R** in the list.
  * **Test ball / Test drill:** try a single ball or the whole sequence without saving (the test drill loops until you press STOP). With the setting **Test ball with reps**, Test ball plays the ball as often as its Reps, in a window with a ball counter and STOP.
  * **Save**, **Save as** (copy into another or a new collection), **Delete**, and **Share drill** (6-character code, see below).
  * Leaving with unsaved changes asks before discarding them.

<img src="./images/editor.png" width="250">

### 6. Share and back up

  * **Share a drill by code:** in the drill editor press *Share drill*. The drill is uploaded to the sharing server and you get a 6-character code. Others use **Settings → Import by code**; the drill lands in **Imported drills**.
  * **Share a collection:** the share button on top of a collection exports it as a CSV file (share sheet on phones and tablets, download on a computer).
  * **Backup to CSV / Import from CSV:** in the Settings. The backup contains all your own collections and drills. Import only **adds**: new collections are created, drills are added to existing ones, nothing is deleted or overwritten.

### 7. Settings

Open the Settings with the gear icon on the home screen.

<img src="./images/settings.png" width="250">

  * **Import & backup:** import by code, import from CSV, backup to CSV.
  * **Theme:** Standard, Ocean, Forest, Dark.
  * **Countdown:** start delay before a drill, 0-5 seconds (0 = start immediately).
  * **Session goal:** training goal in minutes with signal tone, empty or 0 = off (max 999).
  * **Last played drills:** how many drills the Last played drills collection keeps, 5 to 50 (default 20), or **Off** to hide it.
  * **Remote key (experimental, off by default):** pause, resume and stop with a Bluetooth remote, for example a cheap selfie remote. Tested on Android only. Pair the remote in the phone's Bluetooth settings, then use the free app **Key Mapper** to turn the remote's button into the **F9** key (set it up for that remote only, so the phone's own buttons keep working). A small media remote works without Key Mapper: its **Play/Pause** button (MediaPlayPause, keyCode 179) is accepted too. **One press** pauses or resumes, and skips the countdown; **two quick presses** stop. Works in drills, Test drill and Test ball. The page has to stay open and in front. When no drill is running, nothing happens.
  * **MQTT (experimental, off by default):** remote control (pause, resume and stop by messages, for example from a Home Assistant button) and a session report (balls and training time after each session) through a MQTT broker. See **MQTT** below.
  * **Test ball with reps (off by default):** off, Test ball in the drill editor plays 1 ball; on, it plays as many balls as the ball's Reps, with a ball counter and a big STOP.
  * **Debug log:** shows the Bluetooth log at the bottom of the page, useful for bug reports.
  * **Statistics:** your training time per week and month (see below).
  * **Clear last played drills:** empties the Last played drills collection (asks first). Your drills stay.
  * **Reset statistics / Factory reset:** both ask for confirmation. Reset statistics sets balls, drills and training time to zero and deletes the training history. Factory reset deletes all your own collections and drills, resets the Nova collections and the statistics.
  * **About:** version, safety notice and link to GitHub.

#### MQTT

<img src="./images/mqtt-settings.png" width="250"> <img src="./images/mqtt-texts.png" width="250">

Switch on **MQTT** in the Settings. Then:

**MQTT broker** (used by both features below)

  * **Broker address:** the broker's secure WebSocket address, starting with `wss://`. The page is https, so the browser blocks plain `ws://`, also on your home network. Your broker needs a certificate the phone trusts (for example Let's Encrypt). For a first test, the public broker `wss://test.mosquitto.org:8081` works without a login.
  * **Username, Password:** only if your broker needs a login. They are kept in this browser only.
  * The dot at the top shows the connection: green = connected, red = not connected (the line below says why; Nova tries again every 5 seconds). The page has to stay open and in front.

**Remote control** (on by default once MQTT is on)

  * **Topic and message texts (MQTT):** the topic Nova listens to (default `nova/remote`; on a public test broker pick one nobody else uses, like `nova/yourname`), and the message text for each action. Defaults: `pause`, `resume`, `stop`, and `toggle` (pause, or resume if paused; also skips the countdown). Case and spaces are ignored; leave a text empty to switch that action off. JSON with an `action` field, as Zigbee2MQTT sends it (`{"action":"single"}`), works too: then type `single`, `double` and so on as the texts.
  * Messages that the broker kept from earlier (retained) are ignored, so nothing happens by itself when you connect.

**Session report** (off by default)

  * **Send session report (MQTT):** when you press Disconnect, or the robot drops the connection, Nova sends a report to the **Topic** (default `nova/session`):
    `{"balls": 245, "training_s": 1680, "start": "2026-12-19T17:32:00+01:00"}`
    `balls` = balls thrown in this session, `training_s` = seconds the robot was playing drills (as in Statistics), `start` = when you connected the robot.
  * No report when no ball was played. If the page is closed during a session, the report is sent the next time you open Nova.
  * If the broker can't be reached, Nova keeps the reports (up to the 10 latest) and sends them, oldest first, with the next connection. The line under the switch shows the last report sent, or how many are waiting.
  * **Send test** sends `{"balls": 0, "training_s": 0, "start": "…", "test": true}`, to check your Home Assistant side without training.

### 8. Statistics

Open **Settings → Statistics** to see how much you have trained. It works without a robot connection.

| Last 7 days | Last 12 weeks |
| :---: | :---: |
| <img src="./images/statistics.png" width="250"> | <img src="./images/statistics-weeks.png" width="250"> |

  * **Tiles:** training time for this week, last week, this month and last month. *This week* is compared with last week (▲ more, ▼ less); the other tiles show the number of training days.
  * **Chart:** switch between **7 days** (one bar per day, today highlighted) and **12 weeks** (one bar per week, the current week highlighted). The number on a bar is the training time in minutes.
  * Only the time a drill is really running counts: no countdown, no pause, no test drill. Weeks start on Monday.
  * The history is saved on the device (in the browser) and starts with this version, so earlier training does not appear. **Reset statistics** and **Factory reset** delete it.

## CSV format

Collections can be exported and imported as CSV, one row per ball. Rows with the same ball number are variants of one step.

**CSV Format:** `Collection;Ball;Name;Speed;Spin;Type;Height;Drop;BPM;Reps;Active;Scatter;Random`

**Example:**

```csv
Collection;Ball;Name;Speed;Spin;Type;Height;Drop;BPM;Reps;Active;Scatter;Random
Footwork;1;Wide forehand;7;6;top;45;8;60;1;1;0;0
Footwork;2;Wide forehand;7;6;top;45;-8;60;1;1;0;0
Footwork;1;Falkenberg;6.5;5;top;40;7;60;1;1;0;1
Footwork;2;Falkenberg;6.5;5;top;40;-7;60;1;1;0;1
```

  * A collection that does not exist yet is created, up to 50 collections and 100 drills per collection.
  * **Max. 9 active balls per drill** (`Active` = 1). Longer drills are still imported, but the import message lists them and they cannot be played until they are shortened in the editor.
  * For the Nova collections the level is part of the drill name, for example `Push(B) (Lvl 2)`.
  * Version 2 files (`Set;Ball;Name;Speed;Spin;Type;Height;Drop;BPM;Reps` with the sets A, B, C) can still be imported: they become the collections Custom A, B and C.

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
| **Balls per drill** | active balls in one drill (robot limit) | 1 - 9 | 1 |
| **Scatter** | random drop point variation | see editor | - |

## Disclaimer

Unofficial community project, not affiliated with or endorsed by the manufacturer of the Nova S Pro. **Use at your own risk.** Always check the robot's position and settings before you start a drill. The developer accepts no responsibility for damage or injury of any kind.

## Credits & Support

Additional informations: [Wiki](https://github.com/olanga/nova/wiki/General-information)

Spinsight measurements: [Wiki](https://github.com/olanga/nova/wiki/Spinsight-measurements-with-Nova-S-Pro)

Based on findings by [smee](https://github.com/smee/nova-s-custom-drills) and plunder.

Screen Wake Lock based on a pull request by [elton-bt](https://github.com/elton-bt). iOS/Bluefy support based on a pull request by [Martijn Zuidweg](https://github.com/mzuidweg).

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/E1E21PUFEQ)
