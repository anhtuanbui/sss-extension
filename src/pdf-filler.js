/* global PDFLib, module */
(function (root) {
  'use strict';

  // Classic form ink: crisp pure black; bold-italic Helvetica keeps filled answers razor-sharp and visually distinct from upright printed form labels
  const INK_COLOR = { r: 0, g: 0, b: 0 };
  const CIRCLE_COLOR = { r: 0, g: 0, b: 0 };

  /**
   * Standard Helvetica uses WinAnsi encoding. Sanitize smart punctuation / non-Latin glyphs
   * so pdf-lib never throws an encoding error on customer names or notes.
   */
  function sanitizeForWinAnsi(input) {
    if (input === null || input === undefined) return '';
    return String(input)
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/\u2026/g, '...')
      .replace(/\u2022/g, '-')
      .replace(/\u00A0/g, ' ')
      .replace(/\u00AE/g, '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * Draw single-line text, shrinking font size gracefully if needed to fit maxWidth.
   */
  function drawFittedText(page, text, opts) {
    const clean = sanitizeForWinAnsi(text);
    if (!clean) return;
    const {
      x,
      y,
      maxWidth,
      font,
      size = 9.5,
      minSize = 6.8,
      color,
    } = opts;

    let currentSize = size;
    while (currentSize > minSize && font.widthOfTextAtSize(clean, currentSize) > maxWidth) {
      currentSize -= 0.4;
    }

    let finalText = clean;
    if (font.widthOfTextAtSize(finalText, currentSize) > maxWidth) {
      while (finalText.length > 3 && font.widthOfTextAtSize(finalText + '...', currentSize) > maxWidth) {
        finalText = finalText.slice(0, -1);
      }
      finalText = finalText.trimEnd() + '...';
    }

    page.drawText(finalText, {
      x,
      y,
      size: currentSize,
      font,
      color,
    });
  }

  /**
   * Word-wrap text across multiple lines with optional custom first-line x/width.
   */
  function drawWrappedText(page, text, opts) {
    const clean = sanitizeForWinAnsi(text);
    if (!clean) return;
    const {
      firstX,
      firstMaxWidth,
      nextX = firstX,
      nextMaxWidth = firstMaxWidth,
      startY,
      lineHeight = 11.5,
      maxLines = 4,
      font,
      size = 8.5,
      color,
    } = opts;

    const words = clean.split(' ');
    const lines = [];
    let currentLine = '';

    for (const word of words) {
      const limit = lines.length === 0 ? firstMaxWidth : nextMaxWidth;
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= limit) {
        currentLine = candidate;
      } else {
        if (currentLine) {
          lines.push(currentLine);
          if (lines.length >= maxLines) {
            currentLine = '';
            break;
          }
        }
        currentLine = word;
      }
    }
    if (currentLine && lines.length < maxLines) {
      lines.push(currentLine);
    }

    // Truncate last line cleanly if still too wide
    lines.forEach((line, idx) => {
      const lx = idx === 0 ? firstX : nextX;
      const lw = idx === 0 ? firstMaxWidth : nextMaxWidth;
      let textOut = line;
      if (font.widthOfTextAtSize(textOut, size) > lw) {
        while (textOut.length > 3 && font.widthOfTextAtSize(textOut + '...', size) > lw) {
          textOut = textOut.slice(0, -1);
        }
        textOut = textOut.trimEnd() + '...';
      }
      page.drawText(textOut, {
        x: lx,
        y: startY - idx * lineHeight,
        size,
        font,
        color,
      });
    });
  }

  /**
   * Circle a printed option using a clean, unfilled pure-black stadium/circle outline.
   * Uses a pure stroke-only path (no fill, no ExtGState opacity) so the underlying
   * printed text is 100% crisp and unobstructed in every PDF viewer and printer.
   */
  function drawOptionCircle(page, box, circleColor) {
    if (!box) return;
    const w = box.rx * 2;
    const h = box.ry * 2;
    const r = Math.min(box.rx, box.ry);
    if (w - r * 2 <= 0.5) {
      page.drawEllipse({
        x: box.cx,
        y: box.cy,
        xScale: box.rx,
        yScale: box.ry,
        borderColor: circleColor,
        borderWidth: 1.5,
      });
      return;
    }
    const d = `M ${r} 0 L ${w - r} 0 A ${r} ${r} 0 0 1 ${w - r} ${h} L ${r} ${h} A ${r} ${r} 0 0 1 ${r} 0 Z`;
    page.drawSvgPath(d, {
      x: box.cx - box.rx,
      y: box.cy + box.ry,
      borderColor: circleColor,
      borderWidth: 1.5,
    });
  }

  /**
   * Draw a crisp right-aligned black-bordered tag box (used under the IMR number on Classic form).
   */
  function drawClassicTag(page, text, rightX, topY, font, ink) {
    const clean = sanitizeForWinAnsi(text);
    if (!clean) return topY;
    const size = 9.5;
    const padX = 7.5;
    const boxH = 15.5;
    const textW = font.widthOfTextAtSize(clean, size);
    const boxW = textW + padX * 2;
    const boxX = rightX - boxW;
    const boxY = topY - boxH;
    page.drawRectangle({
      x: boxX,
      y: boxY,
      width: boxW,
      height: boxH,
      borderColor: ink,
      borderWidth: 1.25,
    });
    page.drawText(clean, {
      x: boxX + padX,
      y: boxY + 4.4,
      size,
      font,
      color: ink,
    });
    return boxY - 4.5;
  }

  // Exact option outline coordinates (MediaBox: 596.121 x 843.394, origin bottom-left)
  // Padded generously outside the printed glyphs so no letter is ever clipped or covered.
  const OPTION_CIRCLES = {
    houseType: {
      'Single Storey': { cx: 151.0, cy: 551.0, rx: 28.5, ry: 7.4 },
      'Multi Storey': { cx: 210.8, cy: 551.0, rx: 27.8, ry: 7.4 },
    },
    propertyType: {
      Residential: { cx: 409.5, cy: 551.0, rx: 25.0, ry: 7.4 },
      Business: { cx: 458.0, cy: 551.0, rx: 20.0, ry: 7.4 },
    },
    landTitleType: {
      Strata: { cx: 150.5, cy: 528.8, rx: 14.8, ry: 7.4 },
      Torrens: { cx: 186.5, cy: 528.8, rx: 18.5, ry: 7.4 },
    },
    landZoning: {
      Urban: { cx: 391.4, cy: 528.8, rx: 15.2, ry: 7.4 },
      Rural: { cx: 423.0, cy: 528.8, rx: 13.5, ry: 7.4 },
    },
    roofType: {
      Tin: { cx: 124.3, cy: 507.6, rx: 9.5, ry: 7.4 },
      'Clip-Lock': { cx: 156.8, cy: 507.6, rx: 20.8, ry: 7.4 },
      Tiles: { cx: 192.4, cy: 507.6, rx: 11.8, ry: 7.4 },
      'Concrete Flat': { cx: 237.0, cy: 507.6, rx: 29.5, ry: 7.4 },
      Other: { cx: 285.0, cy: 507.6, rx: 14.8, ry: 7.4 },
    },
    difficulty: {
      Easy: { cx: 438.8, cy: 507.6, rx: 11.8, ry: 7.4 },
      Medium: { cx: 472.9, cy: 507.6, rx: 19.5, ry: 7.4 },
      Hard: { cx: 508.4, cy: 507.6, rx: 12.6, ry: 7.4 },
    },
    electricityDistributor: {
      Ausgrid: { cx: 182.8, cy: 399.0, rx: 18.0, ry: 7.4 },
      'Endeavour Energy': { cx: 243.5, cy: 399.0, rx: 39.2, ry: 7.4 },
      Other: { cx: 301.5, cy: 399.0, rx: 14.8, ry: 7.4 },
    },
    existingPhases: {
      '1': { cx: 143.7, cy: 351.0, rx: 6.4, ry: 7.2 },
      '2': { cx: 161.6, cy: 351.0, rx: 6.4, ry: 7.2 },
      '3': { cx: 182.0, cy: 351.0, rx: 6.4, ry: 7.2 },
    },
    proposedPhases: {
      'Single Phase': { cx: 423.8, cy: 351.0, rx: 27.6, ry: 7.4 },
      'Three Phase': { cx: 482.0, cy: 351.0, rx: 27.6, ry: 7.4 },
    },
    smartMeter: {
      Y: { cx: 131.6, cy: 328.8, rx: 6.0, ry: 7.0 },
      N: { cx: 145.6, cy: 328.8, rx: 6.0, ry: 7.0 },
    },
    newBuild: {
      Y: { cx: 211.6, cy: 328.8, rx: 5.5, ry: 7.0 },
      N: { cx: 224.6, cy: 328.8, rx: 5.5, ry: 7.0 },
    },
    offPeakHotWater: {
      Y: { cx: 412.2, cy: 328.8, rx: 6.0, ry: 7.0 },
      N: { cx: 426.3, cy: 328.8, rx: 6.0, ry: 7.0 },
    },
    switchboardUpgrade: {
      Y: { cx: 209.5, cy: 306.8, rx: 6.0, ry: 7.0 },
      N: { cx: 223.4, cy: 306.8, rx: 6.0, ry: 7.0 },
    },
    mainCable: {
      Underground: { cx: 403.0, cy: 306.8, rx: 29.8, ry: 7.4 },
      Overhead: { cx: 458.5, cy: 306.8, rx: 22.0, ry: 7.4 },
    },
    finance: {
      Y: { cx: 116.3, cy: 87.2, rx: 5.6, ry: 7.0 },
      N: { cx: 129.3, cy: 87.2, rx: 5.6, ry: 7.0 },
    },
    stockOrdered: {
      Y: { cx: 469.0, cy: 87.2, rx: 5.8, ry: 7.0 },
      N: { cx: 483.2, cy: 87.2, rx: 5.8, ry: 7.0 },
    },
  };

  // All 23 horizontal fill lines on the scanned Classic template — masked and redrawn as
  // perfectly straight, uniform horizontal vector lines to eliminate scan skew & stair-step glitches.
  const CLASSIC_UNDERLINES = [
    // Client Details
    { x1: 136.0, x2: 520.0, y: 659.0, maskY: 657.2, maskH: 3.6 }, // Client's Name
    { x1: 138.5, x2: 322.5, y: 637.0, maskY: 635.2, maskH: 3.6 }, // Phone Number
    { x1: 386.5, x2: 522.0, y: 637.0, maskY: 635.2, maskH: 3.6 }, // Date of Birth
    { x1: 149.0, x2: 322.5, y: 615.2, maskY: 613.2, maskH: 3.6 }, // Driver Licence No
    { x1: 432.5, x2: 522.0, y: 615.2, maskY: 613.2, maskH: 3.8 }, // Driver Licence Expiry Date
    { x1: 99.5, x2: 522.5, y: 593.2, maskY: 591.2, maskH: 3.6 }, // Email
    // Property Details
    { x1: 299.5, x2: 386.0, y: 504.2, maskY: 502.5, maskH: 3.4 }, // Roof Type Other
    { x1: 156.0, x2: 520.5, y: 473.2, maskY: 471.4, maskH: 3.4 }, // Installation Address
    { x1: 144.0, x2: 298.5, y: 460.0, maskY: 458.2, maskH: 3.6 }, // Installation Date
    { x1: 337.0, x2: 520.5, y: 460.0, maskY: 458.6, maskH: 3.8 }, // Rough In
    // Electricity Details
    { x1: 172.0, x2: 522.5, y: 417.0, maskY: 415.0, maskH: 4.4 }, // Name on Electricity Bill
    { x1: 316.5, x2: 522.0, y: 396.2, maskY: 394.4, maskH: 3.6 }, // Electricity Distributors Other
    { x1: 149.0, x2: 361.5, y: 373.2, maskY: 371.2, maskH: 3.8 }, // Electricity Retailer
    { x1: 384.0, x2: 516.5, y: 373.2, maskY: 372.0, maskH: 3.8 }, // NMI
    // Solar System Details
    { x1: 127.0, x2: 290.0, y: 259.4, maskY: 257.6, maskH: 3.6 }, // Total Panels
    { x1: 366.0, x2: 521.0, y: 259.4, maskY: 258.0, maskH: 3.6 }, // System Size (Kw)
    { x1: 135.0, x2: 519.5, y: 220.4, maskY: 218.8, maskH: 3.6 }, // Panel Model 1 (line 2)
    { x1: 137.0, x2: 155.5, y: 196.2, maskY: 194.2, maskH: 3.4 }, // Total Inverters
    { x1: 228.0, x2: 521.5, y: 196.2, maskY: 194.6, maskH: 4.4 }, // Battery Storage
    { x1: 143.5, x2: 292.0, y: 175.2, maskY: 173.4, maskH: 3.6 }, // Inverter Brand 1
    { x1: 366.5, x2: 521.0, y: 175.2, maskY: 173.4, maskH: 3.6 }, // Inverter Brand 2
    { x1: 146.0, x2: 520.0, y: 151.2, maskY: 149.2, maskH: 4.4 }, // Inverter Model 1
    { x1: 146.0, x2: 520.0, y: 128.2, maskY: 126.2, maskH: 4.4 }, // Inverter Model 2
  ];

  function straightenClassicUnderlines(page, rgb, cleanExPatch) {
    const white = rgb(1, 1, 1);
    const lineColor = rgb(0.08, 0.08, 0.08);
    for (const seg of CLASSIC_UNDERLINES) {
      page.drawRectangle({
        x: seg.x1 - 1.0,
        y: seg.maskY,
        width: seg.x2 - seg.x1 + 2.5,
        height: seg.maskH,
        color: white,
      });
      page.drawLine({
        start: { x: seg.x1, y: seg.y },
        end: { x: seg.x2, y: seg.y },
        thickness: 0.72,
        color: lineColor,
      });
    }

    // Repair stray horizontal line cutting across "Ex" in "Existing Phases:" by patching
    // cleanly with the identical "Ex" glyphs cloned from "Expiry" on the same template.
    if (cleanExPatch) {
      page.drawRectangle({
        x: 71.5,
        y: 348.0,
        width: 10.7,
        height: 8.8,
        color: white,
      });
      page.drawPage(cleanExPatch, {
        x: 72.2,
        y: 348.1,
      });
    }
  }

  /**
   * Fill the original (Classic) Solid Solar Services PDF template and return Uint8Array PDF bytes.
   * @param {ArrayBuffer|Uint8Array} templateBytes
   * @param {Object} formData
   * @param {Object} [pdfLibRef] Optional PDFLib module (for Node testing)
   */
  async function fillClassicPdf(templateBytes, formData, pdfLibRef) {
    const lib = pdfLibRef || root.PDFLib;
    if (!lib) throw new Error('PDFLib is not loaded');

    const { PDFDocument, StandardFonts, rgb } = lib;
    const pdfDoc = await PDFDocument.load(templateBytes);
    const page = pdfDoc.getPages()[0];

    // Use HelveticaBoldOblique for filled answers: razor-sharp & clear in pure black, unmistakably distinct from upright form labels
    const fontFill = await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique);
    const fontTag = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    // Clone the clean "Ex" from "Expiry" on an independent template copy (avoids self-referencing Form XObject)
    const templateCopy = await PDFDocument.load(templateBytes);
    const [cleanExPatch] = await pdfDoc.embedPages(
      [templateCopy.getPages()[0]],
      [{ left: 384.8, bottom: 615.0, right: 394.6, top: 623.6 }]
    );

    const ink = rgb(INK_COLOR.r, INK_COLOR.g, INK_COLOR.b);
    const circleColor = rgb(CIRCLE_COLOR.r, CIRCLE_COLOR.g, CIRCLE_COLOR.b);

    // Replace all slightly skewed/stepped scanned underlines & template artifacts cleanly
    straightenClassicUnderlines(page, rgb, cleanExPatch);

    const f = formData || {};

    // --- Top bar ---
    drawFittedText(page, f.installationTeam, {
      x: 153,
      y: 807.2,
      maxWidth: 212,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    // Top-right IMR / Reference Number + Bridge Select + System Type (Solar / Battery / Solar + Battery)
    const classicRef = sanitizeForWinAnsi(f.referenceNumber);
    let topRightTagTop = 816.5;
    if (classicRef) {
      let refSize = 10.8;
      const maxRefW = 152;
      while (refSize > 7.8 && fontFill.widthOfTextAtSize(classicRef, refSize) > maxRefW) {
        refSize -= 0.4;
      }
      const refW = fontFill.widthOfTextAtSize(classicRef, refSize);
      page.drawText(classicRef, {
        x: 522 - refW,
        y: 807.2,
        size: refSize,
        font: fontFill,
        color: ink,
      });
      topRightTagTop = 800.0;
    }
    if (f.bridgeSelect === 'Yes') {
      topRightTagTop = drawClassicTag(page, 'Bridge Select', 522, topRightTagTop, fontTag, ink);
    }
    if (f.systemType) {
      topRightTagTop = drawClassicTag(page, f.systemType, 522, topRightTagTop, fontTag, ink);
    }
    drawFittedText(page, f.saleBy, {
      x: 113,
      y: 727.0,
      maxWidth: 117,
      font: fontFill,
      size: 10.6,
      color: ink,
    });
    drawFittedText(page, f.recommendedBy, {
      x: 321,
      y: 727.0,
      maxWidth: 100,
      font: fontFill,
      size: 10.6,
      color: ink,
    });
    drawFittedText(page, f.date, {
      x: 457,
      y: 727.0,
      maxWidth: 69,
      font: fontFill,
      size: 10.6,
      color: ink,
    });

    // --- Client Details ---
    drawFittedText(page, f.homeOwnerName, {
      x: 166,
      y: 682.2,
      maxWidth: 354,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawFittedText(page, f.clientName, {
      x: 142,
      y: 661.8,
      maxWidth: 376,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawFittedText(page, f.phoneNumber, {
      x: 144,
      y: 639.8,
      maxWidth: 177,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawFittedText(page, f.dateOfBirth, {
      x: 391,
      y: 639.8,
      maxWidth: 129,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawFittedText(page, f.driverLicenceNo, {
      x: 153,
      y: 618.0,
      maxWidth: 168,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawFittedText(page, f.driverLicenceExpiry, {
      x: 439,
      y: 618.0,
      maxWidth: 81,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawFittedText(page, f.email, {
      x: 106,
      y: 596.0,
      maxWidth: 414,
      font: fontFill,
      size: 10.8,
      color: ink,
    });

    // --- Property Details ---
    drawOptionCircle(page, OPTION_CIRCLES.houseType[f.houseType], circleColor);
    drawOptionCircle(page, OPTION_CIRCLES.propertyType[f.propertyType], circleColor);
    drawOptionCircle(page, OPTION_CIRCLES.landTitleType[f.landTitleType], circleColor);
    drawOptionCircle(page, OPTION_CIRCLES.landZoning[f.landZoning], circleColor);
    drawOptionCircle(page, OPTION_CIRCLES.roofType[f.roofType], circleColor);
    if (f.roofTypeOther) {
      drawFittedText(page, f.roofTypeOther, {
        x: 304,
        y: 506.8,
        maxWidth: 81,
        font: fontFill,
        size: 10.0,
        color: ink,
      });
    }
    drawOptionCircle(page, OPTION_CIRCLES.difficulty[f.difficulty], circleColor);

    drawFittedText(page, f.installationAddress, {
      x: 160,
      y: 475.8,
      maxWidth: 359,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawFittedText(page, f.installationDate, {
      x: 149,
      y: 462.6,
      maxWidth: 147,
      font: fontFill,
      size: 10.6,
      color: ink,
    });
    drawFittedText(page, f.roughIn, {
      x: 344,
      y: 462.6,
      maxWidth: 175,
      font: fontFill,
      size: 10.6,
      color: ink,
    });

    // --- Electricity Details ---
    drawFittedText(page, f.nameOnBill, {
      x: 177,
      y: 419.8,
      maxWidth: 343,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawOptionCircle(
      page,
      OPTION_CIRCLES.electricityDistributor[f.electricityDistributor],
      circleColor
    );
    if (f.electricityDistributorOther) {
      drawFittedText(page, f.electricityDistributorOther, {
        x: 322,
        y: 398.9,
        maxWidth: 198,
        font: fontFill,
        size: 10.2,
        color: ink,
      });
    }
    drawFittedText(page, f.electricityRetailer, {
      x: 154,
      y: 376.0,
      maxWidth: 205,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawFittedText(page, f.nmi, {
      x: 389,
      y: 376.0,
      maxWidth: 126,
      font: fontFill,
      size: 10.8,
      color: ink,
    });

    drawOptionCircle(page, OPTION_CIRCLES.existingPhases[f.existingPhases], circleColor);
    drawOptionCircle(page, OPTION_CIRCLES.proposedPhases[f.proposedPhases], circleColor);
    drawOptionCircle(page, OPTION_CIRCLES.smartMeter[f.smartMeter], circleColor);
    drawOptionCircle(page, OPTION_CIRCLES.newBuild[f.newBuild], circleColor);
    drawOptionCircle(page, OPTION_CIRCLES.offPeakHotWater[f.offPeakHotWater], circleColor);
    drawOptionCircle(page, OPTION_CIRCLES.switchboardUpgrade[f.switchboardUpgrade], circleColor);
    drawOptionCircle(page, OPTION_CIRCLES.mainCable[f.mainCable], circleColor);

    // --- Solar System Details ---
    drawFittedText(page, f.totalPanels, {
      x: 132,
      y: 262.2,
      maxWidth: 157,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawFittedText(page, f.systemSize, {
      x: 372,
      y: 262.2,
      maxWidth: 147,
      font: fontFill,
      size: 10.8,
      color: ink,
    });

    // Panel Model 1 (has extra line underneath if very long)
    drawWrappedText(page, f.panelModel1, {
      firstX: 140,
      firstMaxWidth: 380,
      nextX: 140,
      nextMaxWidth: 380,
      startY: 239.5,
      lineHeight: 16.3,
      maxLines: 2,
      font: fontFill,
      size: 10.6,
      color: ink,
    });

    drawFittedText(page, f.totalInverters, {
      x: 142,
      y: 199.0,
      maxWidth: 18,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawFittedText(page, f.batteryStorage, {
      x: 234,
      y: 199.0,
      maxWidth: 286,
      font: fontFill,
      size: 10.8,
      color: ink,
    });

    drawFittedText(page, f.inverterBrand1, {
      x: 149,
      y: 178.0,
      maxWidth: 142,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawFittedText(page, f.inverterBrand2, {
      x: 373,
      y: 178.0,
      maxWidth: 147,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawFittedText(page, f.inverterModel1, {
      x: 152,
      y: 154.0,
      maxWidth: 367,
      font: fontFill,
      size: 10.8,
      color: ink,
    });
    drawFittedText(page, f.inverterModel2, {
      x: 152,
      y: 131.0,
      maxWidth: 367,
      font: fontFill,
      size: 10.8,
      color: ink,
    });

    drawFittedText(page, f.totalPrice, {
      x: 138,
      y: 107.8,
      maxWidth: 377,
      font: fontFill,
      size: 11.5,
      color: ink,
    });

    drawOptionCircle(page, OPTION_CIRCLES.finance[f.finance], circleColor);
    drawOptionCircle(page, OPTION_CIRCLES.stockOrdered[f.stockOrdered], circleColor);

    // Extra by Alex (multi-line wrapped notes at bottom)
    drawWrappedText(page, f.extraByAlex, {
      firstX: 142,
      firstMaxWidth: 379,
      nextX: 72,
      nextMaxWidth: 449,
      startY: 62.5,
      lineHeight: 12.8,
      maxLines: 4,
      font: fontFill,
      size: 9.8,
      color: ink,
    });

    return pdfDoc.save();
  }

  /**
   * Generate a refined, crisp vector A4 PDF job sheet styled to match solidsolarservices.com.au
   * (Obsidian Black #080807, Solar Yellow #EAD400, Warm Cream #F5F3ED, official logo & contact info).
   * @param {Object} formData
   * @param {Object} [pdfLibRef] Optional PDFLib module (for Node testing)
   * @param {ArrayBuffer|Uint8Array} [logoBytes] Optional PNG bytes of official Solid Solar Services logo
   */
  async function generateRefinedPdf(formData, pdfLibRef, logoBytes) {
    const lib = pdfLibRef || root.PDFLib;
    if (!lib) throw new Error('PDFLib is not loaded');

    const { PDFDocument, StandardFonts, rgb } = lib;
    const pdfDoc = await PDFDocument.create();

    const W = 595.28; // A4 portrait
    const H = 841.89;
    const M = 24; // print-safe margins (8.5mm) for spacious readable typography
    const CW = W - M * 2; // 547.28pt content width

    const page = pdfDoc.addPage([W, H]);
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    // Official Solid Solar Services Brand Palette (solidsolarservices.com.au)
    const C = {
      obsidian: rgb(0.031, 0.031, 0.027), // #080807
      obsidianDeep: rgb(0.035, 0.024, 0.004), // #090601
      charcoal: rgb(0.082, 0.082, 0.082), // #151515
      darkRule: rgb(0.247, 0.247, 0.247), // #3F3F3F
      solarYellow: rgb(0.918, 0.831, 0.0), // #EAD400
      cream: rgb(0.961, 0.953, 0.929), // #F5F3ED
      surface: rgb(1, 1, 1), // #FFFFFF
      text: rgb(0.035, 0.024, 0.004), // #090601
      muted: rgb(0.32, 0.33, 0.35), // darker slate for crisp A4 print readability
      faint: rgb(0.39, 0.405, 0.42), // readable unselected options when printed
      border: rgb(0.78, 0.768, 0.73), // crisp printable borders
      divider: rgb(0.87, 0.86, 0.83),
      white: rgb(1, 1, 1),
      headerMuted: rgb(0.78, 0.78, 0.76),
      headerSub: rgb(0.65, 0.65, 0.63),
    };

    const f = formData || {};

    // Helper: draw section heading (10.5pt bold for easy print scanning)
    function drawSectionHeader(title, yTop) {
      page.drawRectangle({
        x: M,
        y: yTop - 12.5,
        width: 4,
        height: 12.5,
        color: C.solarYellow,
      });
      page.drawText(title, {
        x: M + 9.5,
        y: yTop - 10.2,
        size: 10.2,
        font: fontBold,
        color: C.obsidianDeep,
      });
      const titleW = fontBold.widthOfTextAtSize(title, 10.2);
      page.drawLine({
        start: { x: M + 17 + titleW, y: yTop - 6.6 },
        end: { x: M + CW, y: yTop - 6.6 },
        thickness: 0.8,
        color: C.border,
      });
    }

    // Helper: draw bordered card container
    function drawCard(x, yBottom, w, h, fill = C.surface) {
      page.drawRectangle({
        x,
        y: yBottom,
        width: w,
        height: h,
        color: fill,
        borderColor: C.border,
        borderWidth: 0.9,
      });
    }

    // Helper: horizontal row divider inside a card
    function drawRowDivider(x, y, w) {
      page.drawLine({
        start: { x, y },
        end: { x: x + w, y },
        thickness: 0.7,
        color: C.divider,
      });
    }

    // Helper: vertical column divider inside a row
    function drawColDivider(x, yBottom, yTop) {
      page.drawLine({
        start: { x, y: yBottom },
        end: { x, y: yTop },
        thickness: 0.7,
        color: C.divider,
      });
    }

    // Helper: draw labeled value cell (print-ready 7.5pt label + 10.5pt value)
    function drawCell(x, yBottom, w, h, label, value, opts = {}) {
      const padX = opts.padX ?? 8.5;
      const labelY = yBottom + h - 10.2;
      page.drawText(label.toUpperCase(), {
        x: x + padX,
        y: labelY,
        size: 7.4,
        font: fontBold,
        color: C.muted,
      });

      const valStr = sanitizeForWinAnsi(value);
      const valY = yBottom + 6.2;
      if (valStr) {
        drawFittedText(page, valStr, {
          x: x + padX,
          y: valY,
          maxWidth: w - padX * 2,
          font: opts.bold ? fontBold : fontRegular,
          size: opts.size ?? 10.5,
          minSize: 8.2,
          color: opts.color ?? C.text,
        });
      } else {
        page.drawLine({
          start: { x: x + padX, y: valY - 0.5 },
          end: { x: x + Math.min(w - padX, padX + 95), y: valY - 0.5 },
          thickness: 0.6,
          color: C.border,
        });
      }
    }

    // Helper: draw horizontal option pills inside a cell (print-ready 7.4pt label + 8.8pt pills)
    function drawOptionCell(x, yBottom, w, h, label, options, selectedValue, otherText) {
      const padX = 8.5;
      const labelY = yBottom + h - 9.8;
      page.drawText(label.toUpperCase(), {
        x: x + padX,
        y: labelY,
        size: 7.3,
        font: fontBold,
        color: C.muted,
      });

      let cursorX = x + padX;
      const pillH = 15.2;
      const pillY = yBottom + 3.6;
      const fontSize = 8.8;
      const gap = 4.5;

      for (const opt of options) {
        const isSelected = selectedValue === opt;
        const optFont = isSelected ? fontBold : fontRegular;
        const txtW = optFont.widthOfTextAtSize(opt, fontSize);
        const pillW = txtW + 11;

        page.drawRectangle({
          x: cursorX,
          y: pillY,
          width: pillW,
          height: pillH,
          color: isSelected ? C.charcoal : C.cream,
          borderColor: isSelected ? C.charcoal : C.border,
          borderWidth: 0.75,
        });

        page.drawText(opt, {
          x: cursorX + 5.5,
          y: pillY + 4.4,
          size: fontSize,
          font: optFont,
          color: isSelected ? C.solarYellow : C.faint,
        });

        cursorX += pillW + gap;
      }

      if (selectedValue === 'Other' && sanitizeForWinAnsi(otherText)) {
        const avail = x + w - padX - cursorX;
        if (avail > 20) {
          drawFittedText(page, otherText, {
            x: cursorX + 2,
            y: pillY + 4.0,
            maxWidth: avail - 2,
            font: fontBold,
            size: 9.5,
            color: C.obsidianDeep,
          });
        }
      }
    }

    // =========================================================
    // 1. OBSIDIAN BLACK HEADER BANNER (y: 841.89 down to 776)
    // =========================================================
    const headerBottom = 776;
    page.drawRectangle({
      x: 0,
      y: headerBottom,
      width: W,
      height: H - headerBottom,
      color: C.obsidian,
    });
    // Signature Solar Yellow bottom accent bar (#EAD400)
    page.drawRectangle({
      x: 0,
      y: headerBottom - 3.5,
      width: W,
      height: 3.5,
      color: C.solarYellow,
    });

    // Embed official Solid Solar Services PNG logo if supplied
    let titleStartX = M + 96;
    let logoEmbedded = false;
    if (logoBytes) {
      try {
        const logoImg = await pdfDoc.embedPng(logoBytes);
        const logoH = 46;
        const logoW = (logoImg.width / logoImg.height) * logoH; // ~76.7pt
        page.drawImage(logoImg, {
          x: M,
          y: headerBottom + (H - headerBottom - logoH) / 2,
          width: logoW,
          height: logoH,
        });
        const divX = M + logoW + 11;
        page.drawLine({
          start: { x: divX, y: headerBottom + 13 },
          end: { x: divX, y: H - 13 },
          thickness: 0.85,
          color: C.darkRule,
        });
        titleStartX = divX + 11;
        logoEmbedded = true;
      } catch {
        logoEmbedded = false;
      }
    }

    if (!logoEmbedded) {
      const sunCx = M + 15;
      const sunCy = headerBottom + 33;
      page.drawCircle({ x: sunCx, y: sunCy, size: 7.5, color: C.solarYellow });
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        page.drawLine({
          start: { x: sunCx + Math.cos(a) * 10.2, y: sunCy + Math.sin(a) * 10.2 },
          end: { x: sunCx + Math.cos(a) * 13.8, y: sunCy + Math.sin(a) * 13.8 },
          thickness: 1.6,
          color: C.solarYellow,
        });
      }
      titleStartX = M + 38;
    }

    page.drawText('SOLAR INSTALLATION JOB SHEET', {
      x: titleStartX,
      y: headerBottom + 40,
      size: 13.2,
      font: fontBold,
      color: C.white,
    });
    page.drawText('430 Canterbury Rd, Campsie NSW 2194  ·  0477 773 173', {
      x: titleStartX,
      y: headerBottom + 25.5,
      size: 8.4,
      font: fontRegular,
      color: C.headerMuted,
    });
    page.drawText('sales@solidsolarservices.com.au  ·  solidsolarservices.com.au', {
      x: titleStartX,
      y: headerBottom + 13.5,
      size: 8.2,
      font: fontRegular,
      color: C.headerSub,
    });

    // Right side of banner: IMR Reference Number + Bridge Select / System Type + Signature Solar Yellow summary badge
    const refClean = sanitizeForWinAnsi(f.referenceNumber);
    const metaTags = [];
    if (f.bridgeSelect === 'Yes') metaTags.push('BRIDGE SELECT');
    if (sanitizeForWinAnsi(f.systemType)) {
      metaTags.push(sanitizeForWinAnsi(f.systemType).toUpperCase());
    }
    const metaTagText = metaTags.join('  ·  ');

    const badgeParts = [];
    if (sanitizeForWinAnsi(f.systemSize)) badgeParts.push(`${sanitizeForWinAnsi(f.systemSize)} kW`);
    if (sanitizeForWinAnsi(f.totalPrice)) badgeParts.push(sanitizeForWinAnsi(f.totalPrice));
    const hasBadge = badgeParts.length > 0;

    if (hasBadge) {
      const badgeText = badgeParts.join('  ·  ');
      const bw = Math.max(130, fontBold.widthOfTextAtSize(badgeText, 11) + 24);
      const bx = W - M - bw;
      const hasBothMeta = Boolean(refClean && metaTagText);
      const hasAnyMeta = Boolean(refClean || metaTagText);
      const bh = hasBothMeta ? 24 : hasAnyMeta ? 27 : 30;
      const by = hasBothMeta ? headerBottom + 8 : hasAnyMeta ? headerBottom + 11 : headerBottom + 18;
      page.drawRectangle({
        x: bx,
        y: by,
        width: bw,
        height: bh,
        color: C.solarYellow,
      });
      const tw = fontBold.widthOfTextAtSize(badgeText, 11);
      page.drawText(badgeText, {
        x: bx + (bw - tw) / 2,
        y: by + (bh - 11) / 2 + 1.5,
        size: 11,
        font: fontBold,
        color: C.obsidianDeep,
      });

      if (refClean) {
        const refLabel = /^imr\b/i.test(refClean) ? refClean : `REF: ${refClean}`;
        let refSize = hasBothMeta ? 9.2 : 9.5;
        while (refSize > 7.5 && fontBold.widthOfTextAtSize(refLabel, refSize) > 190) {
          refSize -= 0.4;
        }
        const rw = fontBold.widthOfTextAtSize(refLabel, refSize);
        page.drawText(refLabel, {
          x: W - M - rw,
          y: hasBothMeta ? headerBottom + 50.5 : headerBottom + 45.5,
          size: refSize,
          font: fontBold,
          color: C.white,
        });
      }

      if (metaTagText) {
        let tagSize = 7.8;
        while (tagSize > 6.5 && fontBold.widthOfTextAtSize(metaTagText, tagSize) > 210) {
          tagSize -= 0.3;
        }
        const mw = fontBold.widthOfTextAtSize(metaTagText, tagSize);
        page.drawText(metaTagText, {
          x: W - M - mw,
          y: hasBothMeta ? headerBottom + 38.0 : headerBottom + 45.5,
          size: tagSize,
          font: fontBold,
          color: C.solarYellow,
        });
      }
    } else if (refClean || metaTagText) {
      if (refClean) {
        const refLabel = /^imr\b/i.test(refClean) ? refClean : `REF: ${refClean}`;
        const rw = fontBold.widthOfTextAtSize(refLabel, 10.2);
        page.drawText(refLabel, {
          x: W - M - rw,
          y: metaTagText ? headerBottom + 38 : headerBottom + 29,
          size: 10.2,
          font: fontBold,
          color: metaTagText ? C.white : C.solarYellow,
        });
      }
      if (metaTagText) {
        const mw = fontBold.widthOfTextAtSize(metaTagText, 8.6);
        page.drawText(metaTagText, {
          x: W - M - mw,
          y: refClean ? headerBottom + 23 : headerBottom + 29,
          size: 8.6,
          font: fontBold,
          color: C.solarYellow,
        });
      }
    }

    // =========================================================
    // 2. JOB & SALES META STRIP (y: 766 down to 732, height 34pt)
    // =========================================================
    const metaBottom = 732;
    const metaH = 34;
    drawCard(M, metaBottom, CW, metaH, C.cream);

    const metaCols = [
      { w: CW * 0.28, label: 'Installation Team', val: f.installationTeam, bold: true },
      { w: CW * 0.27, label: 'Sale By', val: f.saleBy },
      { w: CW * 0.27, label: 'Recommended By', val: f.recommendedBy },
      { w: CW * 0.18, label: 'Date', val: f.date, bold: true },
    ];
    let mx = M;
    metaCols.forEach((col, i) => {
      if (i > 0) drawColDivider(mx, metaBottom + 5, metaBottom + metaH - 5);
      drawCell(mx, metaBottom, col.w, metaH, col.label, col.val, {
        bold: col.bold,
        size: 10.2,
      });
      mx += col.w;
    });

    // =========================================================
    // 3. CLIENT DETAILS (title y=723, card y=707 down to 611, 3 rows x 32pt)
    // =========================================================
    drawSectionHeader('CLIENT DETAILS', 723);
    const cliRowH = 32;
    const cliBottom = 611;
    const cliH = cliRowH * 3; // 96pt -> top 707
    drawCard(M, cliBottom, CW, cliH);

    // Row 1: Home Owner Name | Client's Name
    const cR1 = cliBottom + cliRowH * 2;
    drawCell(M, cR1, CW * 0.5, cliRowH, 'Home Owner Name', f.homeOwnerName, { bold: true });
    drawColDivider(M + CW * 0.5, cR1, cR1 + cliRowH);
    drawCell(M + CW * 0.5, cR1, CW * 0.5, cliRowH, "Client's Name", f.clientName, { bold: true });
    drawRowDivider(M, cR1, CW);

    // Row 2: Phone Number | Email
    const cR2 = cliBottom + cliRowH;
    drawCell(M, cR2, CW * 0.34, cliRowH, 'Phone Number', f.phoneNumber, { bold: true });
    drawColDivider(M + CW * 0.34, cR2, cR2 + cliRowH);
    drawCell(M + CW * 0.34, cR2, CW * 0.66, cliRowH, 'Email', f.email);
    drawRowDivider(M, cR2, CW);

    // Row 3: Date of Birth | Driver Licence No | Licence Expiry Date
    const cR3 = cliBottom;
    drawCell(M, cR3, CW * 0.34, cliRowH, 'Date of Birth', f.dateOfBirth);
    drawColDivider(M + CW * 0.34, cR3, cR3 + cliRowH);
    drawCell(M + CW * 0.34, cR3, CW * 0.36, cliRowH, 'Driver Licence No', f.driverLicenceNo);
    drawColDivider(M + CW * 0.7, cR3, cR3 + cliRowH);
    drawCell(M + CW * 0.7, cR3, CW * 0.3, cliRowH, 'Driver Licence Expiry', f.driverLicenceExpiry);

    // =========================================================
    // 4. PROPERTY DETAILS (title y=602, card y=586 down to 450, 4 rows = 136pt)
    // =========================================================
    drawSectionHeader('PROPERTY DETAILS', 602);
    const propR1H = 32;
    const propR2H = 34;
    const propR3H = 34;
    const propR4H = 36;
    const propH = propR1H + propR2H + propR3H + propR4H; // 136pt
    const propBottom = 586 - propH; // 450
    drawCard(M, propBottom, CW, propH);

    // Row 1: Installation Address | Installation Date | Rough In
    const pR1 = 586 - propR1H;
    drawCell(M, pR1, CW * 0.64, propR1H, 'Installation Address', f.installationAddress, {
      bold: true,
      color: C.obsidianDeep,
      size: 10.8,
    });
    drawColDivider(M + CW * 0.64, pR1, pR1 + propR1H);
    drawCell(M + CW * 0.64, pR1, CW * 0.18, propR1H, 'Installation Date', f.installationDate);
    drawColDivider(M + CW * 0.82, pR1, pR1 + propR1H);
    drawCell(M + CW * 0.82, pR1, CW * 0.18, propR1H, 'Rough In', f.roughIn);
    drawRowDivider(M, pR1, CW);

    // Row 2: House Type | Property Type
    const pR2 = pR1 - propR2H;
    drawOptionCell(
      M,
      pR2,
      CW * 0.5,
      propR2H,
      'House Type',
      ['Single Storey', 'Multi Storey'],
      f.houseType
    );
    drawColDivider(M + CW * 0.5, pR2, pR2 + propR2H);
    drawOptionCell(
      M + CW * 0.5,
      pR2,
      CW * 0.5,
      propR2H,
      'Property Type',
      ['Residential', 'Business'],
      f.propertyType
    );
    drawRowDivider(M, pR2, CW);

    // Row 3: Land Title Type | Land Zoning
    const pR3 = pR2 - propR3H;
    drawOptionCell(
      M,
      pR3,
      CW * 0.5,
      propR3H,
      'Land Title Type',
      ['Strata', 'Torrens'],
      f.landTitleType
    );
    drawColDivider(M + CW * 0.5, pR3, pR3 + propR3H);
    drawOptionCell(
      M + CW * 0.5,
      pR3,
      CW * 0.5,
      propR3H,
      'Land Zoning',
      ['Urban', 'Rural'],
      f.landZoning
    );
    drawRowDivider(M, pR3, CW);

    // Row 4: Roof Type | Difficulty
    const pR4 = propBottom;
    drawOptionCell(
      M,
      pR4,
      CW * 0.67,
      propR4H,
      'Roof Type',
      ['Tin', 'Clip-Lock', 'Tiles', 'Concrete Flat', 'Other'],
      f.roofType,
      f.roofTypeOther
    );
    drawColDivider(M + CW * 0.67, pR4, pR4 + propR4H);
    drawOptionCell(
      M + CW * 0.67,
      pR4,
      CW * 0.33,
      propR4H,
      'Difficulty',
      ['Easy', 'Medium', 'Hard'],
      f.difficulty
    );

    // =========================================================
    // 5. ELECTRICITY DETAILS (title y=441, card y=425 down to 289, 4 rows = 136pt)
    // =========================================================
    drawSectionHeader('ELECTRICITY DETAILS', 441);
    const eR1H = 32;
    const eR2H = 34;
    const eR3H = 35;
    const eR4H = 35;
    const elecH = eR1H + eR2H + eR3H + eR4H; // 136pt
    const elecBottom = 425 - elecH; // 289
    drawCard(M, elecBottom, CW, elecH);

    // Row 1: Name on Electricity Bill | Electricity Retailer | NMI
    const eR1 = 425 - eR1H;
    drawCell(M, eR1, CW * 0.44, eR1H, 'Name on Electricity Bill', f.nameOnBill);
    drawColDivider(M + CW * 0.44, eR1, eR1 + eR1H);
    drawCell(M + CW * 0.44, eR1, CW * 0.28, eR1H, 'Electricity Retailer', f.electricityRetailer);
    drawColDivider(M + CW * 0.72, eR1, eR1 + eR1H);
    drawCell(M + CW * 0.72, eR1, CW * 0.28, eR1H, 'NMI', f.nmi, {
      bold: true,
      color: C.obsidianDeep,
      size: 10.8,
    });
    drawRowDivider(M, eR1, CW);

    // Row 2: Electricity Distributor
    const eR2 = eR1 - eR2H;
    drawOptionCell(
      M,
      eR2,
      CW,
      eR2H,
      'Electricity Distributor',
      ['Ausgrid', 'Endeavour Energy', 'Other'],
      f.electricityDistributor,
      f.electricityDistributorOther
    );
    drawRowDivider(M, eR2, CW);

    // Row 3: Existing Phases | Proposed Phases | Main Cable
    const eR3 = eR2 - eR3H;
    drawOptionCell(M, eR3, CW * 0.25, eR3H, 'Existing Phases', ['1', '2', '3'], f.existingPhases);
    drawColDivider(M + CW * 0.25, eR3, eR3 + eR3H);
    drawOptionCell(
      M + CW * 0.25,
      eR3,
      CW * 0.41,
      eR3H,
      'Proposed Phases',
      ['Single Phase', 'Three Phase'],
      f.proposedPhases
    );
    drawColDivider(M + CW * 0.66, eR3, eR3 + eR3H);
    drawOptionCell(
      M + CW * 0.66,
      eR3,
      CW * 0.34,
      eR3H,
      'Main Cable',
      ['Underground', 'Overhead'],
      f.mainCable
    );
    drawRowDivider(M, eR3, CW);

    // Row 4: Smart Meter | New Build | Off-Peak Hot Water | Switchboard Upgrade
    const eR4 = elecBottom;
    const qW = CW / 4;
    drawOptionCell(M, eR4, qW, eR4H, 'Smart Meter', ['Y', 'N'], f.smartMeter);
    drawColDivider(M + qW, eR4, eR4 + eR4H);
    drawOptionCell(M + qW, eR4, qW, eR4H, 'New Build', ['Y', 'N'], f.newBuild);
    drawColDivider(M + qW * 2, eR4, eR4 + eR4H);
    drawOptionCell(M + qW * 2, eR4, qW, eR4H, 'Off-Peak Hot Water', ['Y', 'N'], f.offPeakHotWater);
    drawColDivider(M + qW * 3, eR4, eR4 + eR4H);
    drawOptionCell(
      M + qW * 3,
      eR4,
      qW,
      eR4H,
      'Switchboard Upgrade',
      ['Y', 'N'],
      f.switchboardUpgrade
    );

    // =========================================================
    // 6. SOLAR SYSTEM DETAILS (title y=280)
    // =========================================================
    drawSectionHeader('SOLAR SYSTEM DETAILS', 280);

    // 6a. KPI Summary Strip (y=264 down to 221, height 43pt)
    const kpiBottom = 221;
    const kpiH = 43;
    const kpiGap = 8;
    const kpiW = (CW - kpiGap * 3) / 4;
    const kpis = [
      { label: 'TOTAL PANELS', value: sanitizeForWinAnsi(f.totalPanels) || '-', accent: false },
      {
        label: 'SYSTEM SIZE',
        value: sanitizeForWinAnsi(f.systemSize) ? `${sanitizeForWinAnsi(f.systemSize)} kW` : '-',
        accent: false,
      },
      { label: 'TOTAL INVERTERS', value: sanitizeForWinAnsi(f.totalInverters) || '-', accent: false },
      { label: 'TOTAL PRICE', value: sanitizeForWinAnsi(f.totalPrice) || '-', accent: true },
    ];

    kpis.forEach((k, idx) => {
      const kx = M + idx * (kpiW + kpiGap);
      page.drawRectangle({
        x: kx,
        y: kpiBottom,
        width: kpiW,
        height: kpiH,
        color: k.accent ? C.obsidian : C.cream,
        borderColor: k.accent ? C.obsidian : C.border,
        borderWidth: 0.9,
      });
      if (k.accent) {
        page.drawRectangle({
          x: kx,
          y: kpiBottom + kpiH - 3.2,
          width: kpiW,
          height: 3.2,
          color: C.solarYellow,
        });
      }
      page.drawText(k.label, {
        x: kx + 9,
        y: kpiBottom + kpiH - 13,
        size: 7.4,
        font: fontBold,
        color: k.accent ? C.solarYellow : C.muted,
      });
      drawFittedText(page, k.value, {
        x: kx + 9,
        y: kpiBottom + 8.5,
        maxWidth: kpiW - 18,
        font: fontBold,
        size: 15,
        minSize: 10,
        color: k.accent ? C.white : C.obsidianDeep,
      });
    });

    // 6b. Equipment Table (y=214 down to 92, 30 + 29 + 29 + 34 = 122pt)
    const eqR1H = 30;
    const eqRowH = 29;
    const eqR4H = 34;
    const eqH = eqR1H + eqRowH * 2 + eqR4H; // 122pt
    const eqBottom = 214 - eqH; // 92
    drawCard(M, eqBottom, CW, eqH);

    // Row 1: Panel Model 1 | Battery Storage
    const sR1 = eqBottom + eqR4H + eqRowH * 2;
    drawCell(M, sR1, CW * 0.56, eqR1H, 'Panel Model 1', f.panelModel1, {
      bold: true,
      size: 10.3,
    });
    drawColDivider(M + CW * 0.56, sR1, sR1 + eqR1H);
    drawCell(M + CW * 0.56, sR1, CW * 0.44, eqR1H, 'Battery Storage', f.batteryStorage, {
      bold: true,
      color: C.obsidianDeep,
      size: 10.3,
    });
    drawRowDivider(M, sR1, CW);

    // Row 2: Inverter Brand 1 | Inverter Model 1
    const sR2 = eqBottom + eqR4H + eqRowH;
    drawCell(M, sR2, CW * 0.28, eqRowH, 'Inverter Brand 1', f.inverterBrand1, {
      bold: true,
      size: 10.3,
    });
    drawColDivider(M + CW * 0.28, sR2, sR2 + eqRowH);
    drawCell(M + CW * 0.28, sR2, CW * 0.72, eqRowH, 'Inverter Model 1', f.inverterModel1, {
      size: 10.3,
    });
    drawRowDivider(M, sR2, CW);

    // Row 3: Inverter Brand 2 | Inverter Model 2
    const sR3 = eqBottom + eqR4H;
    drawCell(M, sR3, CW * 0.28, eqRowH, 'Inverter Brand 2', f.inverterBrand2, { size: 10.3 });
    drawColDivider(M + CW * 0.28, sR3, sR3 + eqRowH);
    drawCell(M + CW * 0.28, sR3, CW * 0.72, eqRowH, 'Inverter Model 2', f.inverterModel2, {
      size: 10.3,
    });
    drawRowDivider(M, sR3, CW);

    // Row 4: Finance | Stock Ordered
    const sR4 = eqBottom;
    drawOptionCell(M, sR4, CW * 0.5, eqR4H, 'Finance', ['Y', 'N'], f.finance);
    drawColDivider(M + CW * 0.5, sR4, sR4 + eqR4H);
    drawOptionCell(M + CW * 0.5, sR4, CW * 0.5, eqR4H, 'Stock Ordered', ['Y', 'N'], f.stockOrdered);

    // 6c. Extra by Alex / Job Notes Box (y=85 down to 28, height 57pt)
    const notesBottom = 28;
    const notesH = 57;
    drawCard(M, notesBottom, CW, notesH, C.cream);
    page.drawRectangle({
      x: M,
      y: notesBottom,
      width: 3.6,
      height: notesH,
      color: C.obsidian,
    });
    page.drawRectangle({
      x: M + 3.6,
      y: notesBottom,
      width: 2.0,
      height: notesH,
      color: C.solarYellow,
    });
    page.drawText('EXTRA BY ALEX / SPECIAL NOTES', {
      x: M + 12,
      y: notesBottom + notesH - 12.2,
      size: 7.5,
      font: fontBold,
      color: C.obsidianDeep,
    });
    const extraClean = sanitizeForWinAnsi(f.extraByAlex);
    if (extraClean) {
      drawWrappedText(page, extraClean, {
        firstX: M + 12,
        firstMaxWidth: CW - 20,
        nextX: M + 12,
        nextMaxWidth: CW - 20,
        startY: notesBottom + notesH - 25.5,
        lineHeight: 12.2,
        maxLines: 3,
        font: fontRegular,
        size: 9.6,
        color: C.text,
      });
    } else {
      page.drawText('No additional extras or notes recorded.', {
        x: M + 12,
        y: notesBottom + notesH - 26,
        size: 9.2,
        font: fontRegular,
        color: C.faint,
      });
    }

    // =========================================================
    // 7. FOOTER (y=10)
    // =========================================================
    page.drawLine({
      start: { x: M, y: 21.5 },
      end: { x: M + CW, y: 21.5 },
      thickness: 0.65,
      color: C.border,
    });
    page.drawText(
      'Solid Solar Services  ·  430 Canterbury Rd, Campsie NSW 2194  ·  0477 773 173  ·  solidsolarservices.com.au',
      {
        x: M,
        y: 10.5,
        size: 8.0,
        font: fontRegular,
        color: C.muted,
      }
    );
    const genText = sanitizeForWinAnsi(f.date)
      ? `Prepared ${sanitizeForWinAnsi(f.date)}`
      : 'Prepared via Pylon Form Filler';
    const genW = fontRegular.widthOfTextAtSize(genText, 8.0);
    page.drawText(genText, {
      x: M + CW - genW,
      y: 10.5,
      size: 8.0,
      font: fontRegular,
      color: C.muted,
    });

    return pdfDoc.save();
  }

  /**
   * Unified entry point supporting both 'classic' (original scanned form overlay)
   * and 'refined' (modern crisp vector job sheet).
   */
  async function fillSolarServicesPdf(templateBytes, formData, pdfLibRef, options = {}) {
    const style = options?.style || 'classic';
    if (style === 'refined') {
      return generateRefinedPdf(formData, pdfLibRef, options?.logoBytes);
    }
    return fillClassicPdf(templateBytes, formData, pdfLibRef);
  }

  const api = {
    fillSolarServicesPdf,
    fillClassicPdf,
    generateRefinedPdf,
    sanitizeForWinAnsi,
    OPTION_CIRCLES,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.PdfFiller = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
