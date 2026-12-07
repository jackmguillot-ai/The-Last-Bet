// World layout in low-res pixel space. Everything in the room is placed
// relative to these numbers so art, lighting and UI agree.
export const W = 480;
export const H = 270;
// The frame is rendered at SCALE x the layout resolution: every layer's
// context is transformed so art keeps drawing in layout units, but gets
// SCALE^2 times the pixels to put detail into.
export const SCALE = 2;
export const RW = W * SCALE;
export const RH = H * SCALE;

// One-point perspective room.
export const VP = { x: 240, y: 103 };
export const WALL = { L: 38, R: 442, T: 38, B: 168 };

// Big oval table (center lower than screen middle; near edge runs off-screen).
export const TABLE_E = { cx: 240, cy: 238, rx: 205, ry: 64 };
export const TABLE_RAIL = 9; // rail thickness at the far side

// Light sources.
export const LAMP = { x: 240, y: 35 };
export const NEON = { x: 366, y: 66 };
export const EXIT_SIGN = { x: 150, y: 74 };
export const WINDOW = { x: 205, y: 44, w: 70, h: 28 };
export const CLOCK = { x: 92, y: 66, r: 19 };
export const TV = { x: 40, y: 108, w: 34, h: 26 };
export const SHRINE = { x: 106, y: 138 };
export const DOOR = { x: 127, y: 84, w: 44, h: 84 };
export const BAR = { x: 290, y: 92, w: 150, counterY: 134 };
export const BAR_LAMP = { x: 366, y: 98 };
export const SCONCE = { x: 116, y: 62 };
export const CAMERAS = [
  { x: 52, y: 41, dir: 1 },
  { x: 428, y: 41, dir: -1 },
];

export const DEALER_POS = { x: 240, y: 175, scale: 1.0 };
export const POT_POS = { x: 240, y: 206 };
// your own card sits on the open felt right of the pot, clear of the
// other seats and the dealer subtitle box
export const MY_CARD_POS = { x: 271, y: 218 };

export function tablePoint(angleDeg, inset = 0) {
  const a = (angleDeg * Math.PI) / 180;
  return {
    x: TABLE_E.cx + (TABLE_E.rx - inset) * Math.cos(a),
    y: TABLE_E.cy + (TABLE_E.ry - inset * 0.32) * Math.sin(a),
  };
}

// Visible opponent slots around the far arc (angles on the table ellipse).
export const SLOT_ANGLES = { NL: 196, ML: 222, FL: 252, FR: 288, MR: 318, NR: 344 };

// Which slots are used for a given number of opponents (table size - 1).
export const SLOT_LAYOUTS = {
  0: [],
  1: ['MR'],
  2: ['ML', 'MR'],
  3: ['ML', 'FR', 'MR'],
  4: ['NL', 'ML', 'MR', 'NR'],
  5: ['NL', 'ML', 'FL', 'MR', 'NR'],
};
// For 3 we want balance: replace with left-far/right-far + mid-right.
SLOT_LAYOUTS[3] = ['ML', 'FL', 'MR'];

export function slotGeometry(slotKey) {
  const ang = SLOT_ANGLES[slotKey];
  const rim = tablePoint(ang);
  // Characters sit just outside the rim, pushed outward a little.
  const out = (rim.x - TABLE_E.cx) / TABLE_E.rx;
  const depth = (rim.y - (TABLE_E.cy - TABLE_E.ry)) / (TABLE_E.ry * 0.8); // 0 far .. ~1 near
  // characters sit close: up-close and personal
  const scale = (0.82 + depth * 0.42) * 1.25;
  return {
    key: slotKey,
    angle: ang,
    rim,
    x: rim.x + out * 10 * scale,
    y: rim.y + 1,
    scale,
    facing: out, // -1 left side .. +1 right side
  };
}

// Where a seat's card / chips sit on the felt (between the seat and the pot).
export function seatTableSpot(geom, t = 0.3) {
  return {
    x: geom.rim.x + (POT_POS.x - geom.rim.x) * t,
    y: geom.rim.y + (POT_POS.y + 6 - geom.rim.y) * t + 4,
  };
}
