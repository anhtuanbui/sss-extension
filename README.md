# Solid Solar Services — Pylon Form Filler (Chrome Extension)

Automatically reads the currently open solar project in **Pylon** (`app.getpylon.com`) and fills the **Solid Solar Services** PDF form in one click.

## How to Install in Chrome

1. Open Chrome and go to `chrome://extensions`
2. Turn on **Developer mode** (toggle in the top-right corner)
3. Click **Load unpacked** and select this folder:
   `/Users/anhtuanbui/Projects/SSS Extension`

*(Optional: Click the puzzle piece icon in Chrome's toolbar and pin **Solid Solar Services — Pylon Form Filler** for quick access.)*

## How to Use

1. Open any project in Pylon (e.g., `https://app.getpylon.com/library/.../view/...` or `/map/edit/...`)
2. Click one of the buttons in the bottom-right corner of Pylon (or the extension icon in Chrome's toolbar):
   - **Fill SSS Form** — opens a slide-over review drawer pre-filled from Pylon so you can quickly add any fields not stored in Pylon (such as Date of Birth, Driver Licence, Installation Date, Rough In, etc.), switch between designs, and click **Download Filled PDF** or **Preview / Print**.
   - **⬇ Quick PDF** — immediately generates and downloads the filled PDF in one click.
3. Choose your preferred **PDF Layout** at the bottom of the drawer/popup (remembered automatically for future forms and **Quick PDF**):
   - **✦ Refined** (default) — crisp, modern vector A4 job sheet with Solid Solar Services branding, KPI summary tiles, structured tables, and highlighted option pills.
   - **Classic** — fills your original Solid Solar Services PDF form directly with blue text and circled options.
4. Click **Save defaults** inside *Job & Sales Info* if you want the extension to remember your preferred **Installation Team**, **Sale by**, or **Recommended by** for future forms.

## What Gets Auto-Filled from Pylon

- **Sales & Date**: Sale by (project owner), today's date
- **Client Details**: Home Owner Name, Client's Name, Phone Number, Email
- **Property Details**: House Type (storeys), Property Type (Residential/Business), Roof Type, Installation Address, Proposed Installation Date
- **Electricity Details**: Name on Electricity Bill, Distributor (Ausgrid / Endeavour Energy / Other), Retailer, NMI, Existing Phases, Proposed Phases (from inverter specs), Off-Peak Hot Water, Switchboard Upgrade hint (detected from custom quote line items)
- **Solar System Details**: Total Panels, System Size (kW), Panel Model 1, Total Inverters, Battery Storage, Inverter Brand 1 & 2, Inverter Model 1 & 2, Total Price, Finance (Y/N), Extra by Alex (notes + custom quote extras)
