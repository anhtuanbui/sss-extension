# Solid Solar Services — Pylon Form Filler (Chrome Extension)

Automatically reads the currently open solar project in **Pylon** (`app.getpylon.com`) and fills the **Solid Solar Services** PDF form in one click.

## How to Install in Chrome

### Option 1 — Drag & Drop (Local / Team Install)
1. Run `npm run pack` to build `dist/sss-extension/`, `dist/sss-extension-v<version>.zip`, and `dist/sss-extension-v<version>.crx`.
2. Open Chrome and go to `chrome://extensions`
3. Turn on **Developer mode** (top-right toggle)
4. **Drag and drop** either:
   - `dist/sss-extension-v<version>.crx` onto the `chrome://extensions` page and click **Add extension** *(note: on Windows/macOS, consumer Chrome may disable self-signed `.crx` files after restart unless published on the Chrome Web Store or allowed by enterprise policy)*, **or**
   - the `dist/sss-extension` folder directly onto the `chrome://extensions` page (stays permanently enabled in Developer mode — same as clicking **Load unpacked**).

### Option 2 — Chrome Web Store (Public or Unlisted, 1-Click Install)
1. Run `npm run pack`
2. Upload `dist/sss-extension-v<version>.zip` in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) (set visibility to **Unlisted** to share a private 1-click install link with your team — no Developer mode required)

*(Optional: Click the puzzle piece icon in Chrome's toolbar and pin **Solid Solar Services — Pylon Form Filler** for quick access.)*

## How to Use

1. Open any project in Pylon (e.g., `https://app.getpylon.com/library/.../view/...` or `/map/edit/...`)
2. Click one of the buttons in the bottom-right corner of Pylon (or the extension icon in Chrome's toolbar):
   - **Fill SSS Form** — opens a slide-over review drawer pre-filled from Pylon so you can quickly add any fields not stored in Pylon (such as Date of Birth, Driver Licence, Installation Date, Rough In, etc.), switch between designs, and click **Download Filled PDF** or **Preview / Print**.
   - **⬇ Quick PDF** — immediately generates and downloads the filled PDF in one click.
3. Choose your preferred **PDF Layout** at the bottom of the drawer/popup (remembered automatically for future forms and **Quick PDF**):
   - **✦ Refined** (default) — crisp, modern vector A4 job sheet with Solid Solar Services branding, KPI summary tiles, structured tables, and highlighted option pills.
   - **Classic** — fills your original Solid Solar Services PDF form directly with crisp black bold-italic text, circled options, and Bridge Select / System Type tags under the IMR number.
4. Click **Save defaults** inside *Job & Sales Info* if you want the extension to remember your preferred **Installation Team**, **Sale by**, or **Recommended by** for future forms.

## What Gets Auto-Filled from Pylon

- **Sales & Date**: Sale by (project owner), today's date
- **Client Details**: Home Owner Name, Client's Name, Phone Number, Email
- **Property Details**: House Type (storeys), Property Type (Residential/Business), Roof Type, Installation Address, Proposed Installation Date
- **Electricity Details**: Name on Electricity Bill, Distributor (Ausgrid / Endeavour Energy / Other), Retailer, NMI, Existing Phases, Proposed Phases (from inverter specs), Off-Peak Hot Water, Switchboard Upgrade hint (detected from custom quote line items)
- **Solar System Details**: Total Panels, System Size (kW), Panel Model 1, Total Inverters, Battery Storage, Inverter Brand 1 & 2, Inverter Model 1 & 2, Total Price, Finance (Y/N), Extra by Alex (notes + custom quote extras)
