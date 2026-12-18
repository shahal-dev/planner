// Camera and lens database.
// Cameras: [brand, model, sensor width mm, sensor height mm, horizontal pixels]
// Lenses: [brand, name, min focal mm, max focal mm, max aperture f/]
// Sensor sizes and pixel counts are manufacturer specs (rounded); add your own gear in the app.

const FF = [35.9, 23.9], APSC = [23.5, 15.6], CANON_APSC = [22.3, 14.9], MFT = [17.3, 13.0], ONE_INCH = [13.2, 8.8], GFX = [43.8, 32.9];

export const CAMERAS = [
  ['Sony', 'α7 IV', ...FF, 7008], ['Sony', 'α7R V', ...FF, 9504], ['Sony', 'α7S III', ...FF, 4240],
  ['Sony', 'α7 III', ...FF, 6000], ['Sony', 'α7C II', ...FF, 7008], ['Sony', 'α1 II', ...FF, 8640],
  ['Sony', 'α9 III', ...FF, 6000], ['Sony', 'α6700', ...APSC, 6192], ['Sony', 'α6400', ...APSC, 6000],
  ['Sony', 'ZV-E10 II', ...APSC, 6192],
  ['Canon', 'EOS R5 Mark II', 36, 24, 8192], ['Canon', 'EOS R6 Mark II', 35.9, 23.9, 6000], ['Canon', 'EOS R8', 36, 24, 6000],
  ['Canon', 'EOS R', 36, 24, 6720], ['Canon', 'EOS RP', 35.9, 24, 6240], ['Canon', 'EOS 5D Mark IV', 36, 24, 6720],
  ['Canon', 'EOS 6D Mark II', 35.9, 24, 6240], ['Canon', 'EOS R7', ...CANON_APSC, 6960], ['Canon', 'EOS R10', ...CANON_APSC, 6000],
  ['Canon', 'EOS R50', ...CANON_APSC, 6000], ['Canon', 'EOS 90D', ...CANON_APSC, 6960], ['Canon', 'EOS 200D / SL3', ...CANON_APSC, 6000],
  ['Canon', 'EOS 1500D / T7', ...CANON_APSC, 6000],
  ['Nikon', 'Z8', 35.9, 23.9, 8256], ['Nikon', 'Z9', 35.9, 23.9, 8256], ['Nikon', 'Z6 III', 35.9, 23.9, 6048],
  ['Nikon', 'Z6 II', 35.9, 23.9, 6048], ['Nikon', 'Z7 II', 35.9, 23.9, 8256], ['Nikon', 'Z5 II', 35.9, 23.9, 6016],
  ['Nikon', 'Zf', 35.9, 23.9, 6048], ['Nikon', 'Z50 II', 23.5, 15.7, 5568], ['Nikon', 'Z fc', 23.5, 15.7, 5568],
  ['Nikon', 'D850', 35.9, 23.9, 8256], ['Nikon', 'D750', 35.9, 24, 6016], ['Nikon', 'D7500', 23.5, 15.6, 5568],
  ['Nikon', 'D5600', 23.5, 15.6, 6000], ['Nikon', 'D3500', 23.5, 15.6, 6000],
  ['Fujifilm', 'X-T5', ...APSC, 7728], ['Fujifilm', 'X-H2', ...APSC, 7728], ['Fujifilm', 'X-H2S', ...APSC, 6240],
  ['Fujifilm', 'X-T50', ...APSC, 7728], ['Fujifilm', 'X-S20', ...APSC, 6240], ['Fujifilm', 'X100VI', ...APSC, 7728],
  ['Fujifilm', 'GFX100S II', ...GFX, 11648], ['Fujifilm', 'GFX50S II', ...GFX, 8256],
  ['Panasonic', 'Lumix S5 II', 35.6, 23.8, 6000], ['Panasonic', 'Lumix S1R', 36, 24, 8368],
  ['Panasonic', 'Lumix GH7', ...MFT, 5776], ['Panasonic', 'Lumix G9 II', ...MFT, 5776],
  ['OM System', 'OM-1 Mark II', ...MFT, 5184], ['OM System', 'OM-5', ...MFT, 5184],
  ['Pentax', 'K-1 Mark II', 35.9, 24, 7360], ['Pentax', 'K-3 Mark III', 23.3, 15.5, 6192],
  ['Leica', 'Q3', 36, 24, 9520], ['Leica', 'M11', 36, 24, 9528],
  ['DJI', 'Mavic 3 Pro (Hasselblad)', ...MFT, 5280], ['DJI', 'Air 3S (main)', 13.2, 8.8, 5472], ['DJI', 'Mini 4 Pro', 9.6, 7.2, 8064],
  ['Sony', 'RX100 VII', ...ONE_INCH, 5472],
  ['Generic', 'Full frame 36×24', 36, 24, 6000], ['Generic', 'APS-C 1.5×', 23.6, 15.7, 6000],
  ['Generic', 'APS-C 1.6× (Canon)', 22.3, 14.9, 6000], ['Generic', 'Micro Four Thirds', 17.3, 13, 5184],
  ['Generic', '1-inch', 13.2, 8.8, 5472], ['Generic', 'Medium format 44×33', 43.8, 32.9, 8256],
];

export const LENSES = [
  // Ultra-wide and astro primes
  ['Generic', '8 mm fisheye', 8, 8, 3.5], ['Samyang / Rokinon', '12 mm f/2', 12, 12, 2], ['Laowa', '12 mm f/2.8 Zero-D', 12, 12, 2.8],
  ['Samyang / Rokinon', '14 mm f/2.8', 14, 14, 2.8], ['Sigma', '14 mm f/1.4 DG DN Art', 14, 14, 1.4], ['Sony', 'FE 14 mm f/1.8 GM', 14, 14, 1.8],
  ['Laowa', '15 mm f/2 Zero-D', 15, 15, 2], ['Viltrox', '16 mm f/1.8', 16, 16, 1.8], ['Sigma', '16 mm f/1.4 DC DN', 16, 16, 1.4],
  ['Sony', 'FE 20 mm f/1.8 G', 20, 20, 1.8], ['Sigma', '20 mm f/1.4 DG DN Art', 20, 20, 1.4], ['Nikon', 'Z 20 mm f/1.8 S', 20, 20, 1.8],
  ['Samyang / Rokinon', '24 mm f/1.4', 24, 24, 1.4], ['Sony', 'FE 24 mm f/1.4 GM', 24, 24, 1.4], ['Sigma', '24 mm f/1.4 DG DN Art', 24, 24, 1.4],
  ['Canon', 'RF 24 mm f/1.8 Macro', 24, 24, 1.8], ['Generic', '28 mm f/2.8', 28, 28, 2.8],
  // Standard primes
  ['Generic', '35 mm f/1.8', 35, 35, 1.8], ['Sigma', '35 mm f/1.4 DG DN Art', 35, 35, 1.4], ['Canon', 'RF 35 mm f/1.8', 35, 35, 1.8],
  ['Generic', '50 mm f/1.8', 50, 50, 1.8], ['Generic', '50 mm f/1.4', 50, 50, 1.4], ['Sony', 'FE 50 mm f/1.2 GM', 50, 50, 1.2],
  ['Canon', 'RF 50 mm f/1.8 STM', 50, 50, 1.8], ['Nikon', 'Z 50 mm f/1.8 S', 50, 50, 1.8], ['Fujifilm', 'XF 33 mm f/1.4', 33, 33, 1.4],
  ['Fujifilm', 'XF 23 mm f/1.4', 23, 23, 1.4], ['Sigma', '30 mm f/1.4 DC DN', 30, 30, 1.4], ['Sigma', '56 mm f/1.4 DC DN', 56, 56, 1.4],
  // Portrait and short tele primes
  ['Generic', '85 mm f/1.8', 85, 85, 1.8], ['Sigma', '85 mm f/1.4 DG DN Art', 85, 85, 1.4], ['Samyang / Rokinon', '135 mm f/2', 135, 135, 2],
  ['Generic', '105 mm f/2.8 Macro', 105, 105, 2.8], ['Sigma', '105 mm f/1.4 Art', 105, 105, 1.4], ['Canon', 'RF 85 mm f/2 Macro', 85, 85, 2],
  // Long primes
  ['Canon', 'RF 600 mm f/11', 600, 600, 11], ['Canon', 'RF 800 mm f/11', 800, 800, 11], ['Nikon', 'Z 400 mm f/4.5', 400, 400, 4.5],
  ['Nikon', 'Z 600 mm f/6.3 PF', 600, 600, 6.3], ['Nikon', 'Z 800 mm f/6.3 PF', 800, 800, 6.3], ['Sony', 'FE 300 mm f/2.8 GM', 300, 300, 2.8],
  // Zooms: wide
  ['Sony', 'FE 12–24 mm f/2.8 GM', 12, 24, 2.8], ['Sony', 'FE 16–35 mm f/2.8 GM II', 16, 35, 2.8], ['Sony', 'FE 16–35 mm f/4 PZ', 16, 35, 4],
  ['Canon', 'RF 15–35 mm f/2.8', 15, 35, 2.8], ['Canon', 'RF 14–35 mm f/4', 14, 35, 4], ['Canon', 'RF 10–20 mm f/4', 10, 20, 4],
  ['Nikon', 'Z 14–24 mm f/2.8 S', 14, 24, 2.8], ['Nikon', 'Z 14–30 mm f/4 S', 14, 30, 4], ['Sigma', '14–24 mm f/2.8 DG DN Art', 14, 24, 2.8],
  ['Tamron', '17–28 mm f/2.8', 17, 28, 2.8], ['Generic', '10–18 mm f/4 (APS-C)', 10, 18, 4], ['Generic', '10–20 mm f/4 (APS-C)', 10, 20, 4],
  ['Sigma', '10–18 mm f/2.8 DC DN', 10, 18, 2.8], ['Fujifilm', 'XF 8–16 mm f/2.8', 8, 16, 2.8], ['Fujifilm', 'XF 10–24 mm f/4', 10, 24, 4],
  // Zooms: standard
  ['Sony', 'FE 24–70 mm f/2.8 GM II', 24, 70, 2.8], ['Sony', 'FE 24–105 mm f/4 G', 24, 105, 4], ['Sony', 'FE 28–60 mm f/4–5.6', 28, 60, 4],
  ['Canon', 'RF 24–70 mm f/2.8', 24, 70, 2.8], ['Canon', 'RF 24–105 mm f/4', 24, 105, 4], ['Canon', 'RF 24–105 mm f/4–7.1', 24, 105, 4],
  ['Canon', 'RF 28–70 mm f/2.8', 28, 70, 2.8], ['Nikon', 'Z 24–70 mm f/2.8 S', 24, 70, 2.8], ['Nikon', 'Z 24–120 mm f/4 S', 24, 120, 4],
  ['Nikon', 'Z 24–70 mm f/4 S', 24, 70, 4], ['Tamron', '28–75 mm f/2.8 G2', 28, 75, 2.8], ['Sigma', '24–70 mm f/2.8 DG DN II Art', 24, 70, 2.8],
  ['Sigma', '18–50 mm f/2.8 DC DN', 18, 50, 2.8], ['Generic', '18–55 mm kit (APS-C)', 18, 55, 3.5], ['Generic', '18–135 mm (APS-C)', 18, 135, 3.5],
  ['Generic', '16–50 mm kit (APS-C)', 16, 50, 3.5], ['Fujifilm', 'XF 16–55 mm f/2.8', 16, 55, 2.8], ['Fujifilm', 'XF 18–55 mm f/2.8–4', 18, 55, 2.8],
  ['Tamron', '17–70 mm f/2.8 (APS-C)', 17, 70, 2.8], ['Generic', '12–40 mm f/2.8 (MFT)', 12, 40, 2.8], ['Generic', '12–60 mm (MFT)', 12, 60, 2.8],
  // Zooms: telephoto
  ['Sony', 'FE 70–200 mm f/2.8 GM II', 70, 200, 2.8], ['Sony', 'FE 70–200 mm f/4 G II', 70, 200, 4], ['Sony', 'FE 100–400 mm GM', 100, 400, 4.5],
  ['Sony', 'FE 200–600 mm G', 200, 600, 5.6], ['Canon', 'RF 70–200 mm f/2.8', 70, 200, 2.8], ['Canon', 'RF 100–400 mm f/5.6–8', 100, 400, 5.6],
  ['Canon', 'RF 100–500 mm L', 100, 500, 4.5], ['Canon', 'RF 200–800 mm', 200, 800, 6.3], ['Nikon', 'Z 70–200 mm f/2.8 S', 70, 200, 2.8],
  ['Nikon', 'Z 100–400 mm S', 100, 400, 4.5], ['Nikon', 'Z 180–600 mm', 180, 600, 5.6], ['Tamron', '70–180 mm f/2.8 G2', 70, 180, 2.8],
  ['Tamron', '150–500 mm', 150, 500, 5], ['Sigma', '150–600 mm DG DN Sports', 150, 600, 5], ['Sigma', '60–600 mm DG DN Sports', 60, 600, 4.5],
  ['Sigma', '100–400 mm DG DN', 100, 400, 5], ['Generic', '55–250 mm (APS-C)', 55, 250, 4], ['Generic', '70–300 mm', 70, 300, 4.5],
  ['Fujifilm', 'XF 70–300 mm', 70, 300, 4], ['Fujifilm', 'XF 150–600 mm', 150, 600, 5.6],
];

export function camLabel(c) { return `${c[0]} ${c[1]}`; }
export function lensLabel(l) { return `${l[0]} ${l[1]}`; }

// Field of view in degrees for a sensor dimension and focal length (rectilinear).
export function fov(sensorMm, focalMm) {
  return 2 * Math.atan(sensorMm / (2 * focalMm)) * 180 / Math.PI;
}

// NPF rule (Frédéric Michaud): max exposure for pin-point stars, at the celestial equator.
export function npf(aperture, focal, pitchUm, decDeg = 0) {
  const k = Math.cos(decDeg * Math.PI / 180) || 1;
  return (35 * aperture + 30 * pitchUm) / focal / k;
}

export function rule500(focal, cropFactor) {
  return 500 / (focal * cropFactor);
}

// Hyperfocal distance (m) using circle of confusion = sensor diagonal / 1500.
export function hyperfocal(focal, aperture, sw, sh) {
  const coc = Math.hypot(sw, sh) / 1500;
  return (focal * focal / (aperture * coc) + focal) / 1000;
}
