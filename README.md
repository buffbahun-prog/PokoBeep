# PokoBeep · Inventory v0.5

## Count your first product

1. Tap the orange scan button. Fit one barcode or QR code inside the frame or tap **Enter barcode manually**. Choose **No barcode? Add product** for loose goods.
2. For a new item, enter a name and the total quantity. Include size or unit in the name if useful, for example “Sugar (kg)”. You can use 12.5 or १२.५.
3. **More details** holds the optional low-stock level, buying price, printed price and selling price. Use rupees, with up to two decimal places. A blank means unknown. Zero is a valid entry.
4. Tap **Save product**. For goods with no printed code, scroll down to **Save barcode image** and print the PNG for the container or shelf. You can also enter its SHOP code manually.
5. Scan the same barcode or use **My products** to look up an item. **Add stock** increases the count by the amount received. **Edit product** lets you replace the total after a recount, change prices or correct a name. The list and details show a low-stock warning at or below your chosen level.
6. **Product information** shows the automatic ID and dates. **Scan next product** opens the camera again.

## Scan on Android

Tap the same orange scan button and allow camera access. Keep one barcode or QR code inside the orange corners. Use **1×** for a wide label. For tiny print, move back until the label is clear, then tap **2×**. The app uses camera zoom when available and enlarges the image otherwise. It requests continuous autofocus where supported. If the first two seconds pass without a read, the scanner tries to refocus once at the center of the guide on supported cameras. If you see **Tap to focus**, tap the code to try again. When available, a tap requests a fresh focus sweep, then returns to continuous focus. Some cameras can only refocus at the center.

If the bars stay blurry, tap **Switch camera** and try the same label at **1×**. This button appears when the browser identifies another rear camera. After a successful scan the app remembers the rear camera on this device, when the browser supplies its ID and facing direction. If the saved camera becomes unavailable the app tries the default camera again.

One short beep confirms that the camera read a code. The sound uses the phone’s media volume. Manual entry stays silent. Check the product name before changing the count. A printed barcode and a QR link count as different IDs if their text differs. Use the same code each time. Some QR codes lead to a brand’s website and are shared by several products. PokoBeep reads single-line QR text up to 2,048 characters and never opens links. Backups with codes over 128 characters require this version or newer.

PokoBeep checks which formats the phone can read and uses the built-in detector where available. If it is unavailable, fails, or stops responding, the bundled ZXing reader takes over for that scan. ZXing also checks after three consecutive misses to catch formats the phone skips. **Enter barcode manually** stays available throughout.

Both readers use the same visible scan area and the same inventory lookup. To match earlier scans, a UPC-A reported as a 13-digit EAN with a leading zero is saved as its 12-digit UPC-A. Other codes, including shop labels, keep their leading zeros. The app does not upload images or barcode numbers.

To check your phone, open the installed app after **Offline ready** and switch to airplane mode. Scan a known grocery item and one of your printed shop labels. Check the product names and counts. Opening a product leaves the count unchanged. Camera quality and lighting affect how well either reader works.

## Low stock alerts

1. Open a product and choose **Edit product → More details → Alert me when stock reaches**. Set a number and save. Leave it blank for no alerts, or use 0 for an out-of-stock alert only.
2. On the installed Android app, open **My products → Turn on phone alerts** and tap **Allow**. You can also turn them on from a stock pop-up. Android may show the product name and quantity on the lock screen. To stop phone notifications, use **My products → Phone alerts on · Turn off**. The in-app pop-up still works.
3. Try saving a product with 11 left and a minimum of 10. Edit the count to 10 and save. You should see the name and **10 left**. Tap **OK** to dismiss, or **Add stock** to enter a delivery. Tapping a phone notification opens that product after any active edit finishes.

The app checks saved counts on this device, including new products already at or below the minimum. It warns once as stock reaches or falls below the minimum, then separately at zero. Restock above the minimum to reset the low-stock warning. An edit from 9 to 8 does not repeat the same alert. No background service checks the shop while the app is closed.

The standalone HTML preview shows in-app warnings only. For Android notifications, use the full app from HTTPS or localhost with the service worker active. If alerts are blocked, check Chrome site permissions and Android notification settings. Android controls whether a banner appears and whether it makes a sound.

## Choose a backup folder on Android

1. Use the installed PWA in a current version of Chrome. To upgrade an existing installation, serve the new dist folder from the same address and browser profile. Close older tabs and reopen the app. The database upgrade preserves the v0.2 products.
2. Tap **Choose folder**. PokoBeep suggests Documents. Select local storage on the phone and approve Android’s folder prompt. If Documents is unavailable, pick a writable folder or create a dedicated PokoBeep folder and select it.
3. The app creates PokoBeep/inventory.json inside the chosen folder. Selecting PokoBeep itself uses that folder directly. Confirm **Backed up** on the home screen. Tap the folder status at any time to check the last successful copy, retry, change folders or download a separate JSON file.
4. Try one low-risk product first. After it says **Backed up**, look in the Files app for inventory.json. Fully close and reopen PokoBeep. Check the status and change the count. Verify that the file updates before relying on the setup for real stock.

The app saves changes to IndexedDB first, then updates the folder while it has access. A failed copy leaves the app usable. If folder permission expires, **Backup paused** opens once at the next break in scanning or editing. Choose **Allow access** to let Chrome ask for permission and retry the backup. **Later** or the close button lets you continue. Tap **Backup paused** on the home screen to retry any time. The reminder can appear again on a fresh launch or if access is lost again after a successful backup. A full device or missing file gets a separate explanation in backup settings. Chrome may ask again after a restart. If the folder moved or access cannot be renewed, choose it again. Reopening the app also checks for unsaved changes. **Offline ready** means the app files are cached. Only **Backed up** refers to the inventory file.

When replacing a nonempty file, PokoBeep keeps the first previous version it sees for each local date in backups/YYYY-MM-DD.json. These copies are created on changes, without a background timer. No automated cleanup is performed. Prices in the file are stored in paisa. SHOP barcode images are regenerated from the product records.

## Recover inventory

If app data is lost, select the existing PokoBeep folder before adding products. Check the count and date and choose **Restore products**. For a standalone backup, open **Backup files → Restore from file** in an empty installation. Choose a JSON file and confirm. File restoration leaves automatic backup off until a folder is linked. A conflicting folder is never merged into existing products. If the two inventories differ, download a separate copy and use a fresh folder.

The inventory and JSON files stay local. They do not sync across devices. The JSON contains readable product prices, so use a private location. Keep a periodic copy on a second device in case the phone is lost. Clearing browser data deletes the app’s database and folder permission. Do not clear it to test recovery. Use another browser profile or device and a separate copy instead.

The standalone preview is for testing. File viewers can restrict folder access or persistent storage. If the picker is unavailable, **Backup files → Download a copy** provides a manual backup. Use the full project for installation.

## Run locally on Linux

From the extracted PokoBeep folder, run the following command with Python 3 installed.

    python3 -m http.server 8080 --bind 127.0.0.1 --directory dist

Open http://localhost:8080/ in a browser on the same device. This command only serves static files. There is no app backend, account, API, build step or package installation. Opening index.html directly skips service worker installation.

## Install on a phone

1. Serve the contents of dist together from a trusted HTTPS address, or run a static file server on the phone itself with dist as the root and open http://localhost:8080/ on that same phone. An ordinary HTTP address pointing to a laptop on Wi-Fi will generally block the camera and offline installation.
2. Open the address in your phone browser and wait for **Offline ready**. Allow camera access when you first tap **Scan barcode**.
3. In Android Chrome, open the menu and choose **Add to Home screen** or **Install app**. In iPhone Safari use **Share → Add to Home Screen**, enabling **Open as Web App** if offered.
4. Launch the smiling PokoBeep icon once with the address still available. Wait for **Offline ready** in the installed app, then try reopening in airplane mode. Keep the address the same for updates. Clearing site data removes the offline cache.

The separate preview HTML is for trying the design immediately. It contains all its own resources. Browser file viewers may restrict JavaScript and camera access. Use the full project for installation.

## Deploy offline updates

For the existing Cloudflare Worker, run Wrangler from the repository root. The configuration serves `dist` and runs `node scripts/version-cache.mjs` before deployment. No extra dashboard build command is needed for `npx wrangler deploy`. A plain file upload or a deployment from inside `dist` skips this hook.

The script updates the cache name and file list in the deployment copy of `dist/sw.js`. It fingerprints the worker code and app files, including local fonts, icons and barcode readers. Identical bundles reuse the same name. Keep the local defaults between the bundle markers in Git. If you run Wrangler locally, leave its generated block out of your commit. Use Node 22 or later for `node --test tests/cache.test.mjs`.

Open the app online after an update. Once the new files finish downloading, reopen the app to use them. An update does not force a reload while someone is counting stock. Old app files are removed after installation succeeds. Inventory, labels and backup preferences remain on the device. Keep using the same production address. Use sample products on preview URLs, which have separate browser storage.

## Source

- dist/index.html and dist/style.css provide the mobile screens.
- dist/app.js manages camera access, manual entry, native BarcodeDetector and the local ZXing fallback.
- dist/inventory.js manages registration, lookup, price entry, restocking and recounts.
- dist/storage.js stores products in IndexedDB with a unique barcode index and checks for stale edits. Shop barcode PNGs are cached in OPFS where available. A label can be recreated from its saved code.
- dist/manifest.webmanifest and dist/img supply the app identity and home-screen icons.
- dist/backup.js and dist/folder-ui.js handle local folder backups, validation and recovery.
- dist/stock-alerts.js manages stock thresholds, pop-ups and optional phone notifications.
- dist/sw.js handles notification taps and caches the offline files. Wrangler generates the deployment cache version from the files in dist.

There is no backend, analytics or camera upload. Scanned QR text is never opened as a link. The scanner supports EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39, ITF and QR. Shop labels use Code 128. ZXing JS 0.21.3 (Apache 2.0), JsBarcode 3.12.1 (MIT), Nunito and Baloo 2 (SIL OFL) are bundled locally. See the license files in dist/vendor and dist/fonts.
