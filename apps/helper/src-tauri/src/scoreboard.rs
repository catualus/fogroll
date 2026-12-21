//! Whether a frame of the game shows the end scoreboard, for the watcher: the check in
//! packages/scoreboard/src/board.ts, step for step, so the watcher needn't send frames to the
//! window to ask. Both are held to the same answers on drawn boards
//! (packages/scoreboard/fixtures, made by `pnpm --filter @fogroll/scoreboard fixtures`): change
//! one, change the other, and make the fixtures again.
//!
//! Only the end scoreboard is ever looked for: nothing here reads the match itself.

/// The height the layout was measured at.
pub const MEASURED: f64 = 1440.0;
/// How much of the game's picture the window reads, from its left edge, as a share of its height.
pub const KEEP: f64 = 1060.0 / MEASURED;
/// Each player's name line, top to bottom; the killer's is last.
const NAME_LINES: [f64; 5] = [396.0, 533.0, 670.0, 806.0, 943.0];
/// The fate icon: centred on the name line, this far across, in a box this wide.
const FATE_X: f64 = 290.0;
const FATE_SIDE: f64 = 48.0;
/// The start of the red title: its first 100 px, which any language's title fills.
const TITLE: Rect = Rect { x: 110.0, y: 152.0, w: 100.0, h: 38.0 };
/// Beside the title, where the end screens have no red: left of it, above and below.
const AROUND_TITLE: [Rect; 3] = [
    Rect { x: 60.0, y: 152.0, w: 40.0, h: 38.0 },
    Rect { x: 110.0, y: 112.0, w: 100.0, h: 34.0 },
    Rect { x: 110.0, y: 200.0, w: 100.0, h: 32.0 },
];
/// The title's middle red, as taken.
const TITLE_RED: f64 = 204.0;
/// Each player's score: this far across and wide, starting this far below the name line.
const SCORE_X: f64 = 940.0;
const SCORE_W: f64 = 90.0;
const SCORE_BELOW: f64 = 50.0;
const SCORE_H: f64 = 34.0;
/// How far above the rest of its box a digit's pixels are, as taken.
const SCORE_LIFT: f64 = 60.0;
/// Where a fate icon's white starts, as taken.
const WHITE: f64 = 160.0;

/// A box in a frame, in pixels; may lie partly outside it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    /// The whole pixels the box covers, kept inside a `width` × `height` frame, as x0, y0, x1, y1
    /// (x1 and y1 just outside). Rounded as JavaScript's Math.round does, as board.ts is.
    pub fn pixels(&self, width: u32, height: u32) -> (u32, u32, u32, u32) {
        let round = |v: f64| (v + 0.5).floor();
        let clamp = |v: f64, most: u32| v.max(0.0).min(most as f64) as u32;
        (
            clamp(round(self.x), width),
            clamp(round(self.y), height),
            clamp(round(self.x + self.w), width),
            clamp(round(self.y + self.h), height),
        )
    }
}

/// A frame to look at: its size, and any pixel's red, green and blue.
pub trait Pixels {
    fn size(&self) -> (u32, u32);
    /// The pixel at (x, y), inside the size.
    fn rgb(&self, x: u32, y: u32) -> [u8; 3];
}

/// Where the game's picture sits in a frame, and its scale against the measured layout.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Layout {
    pub x: f64,
    pub y: f64,
    pub k: f64,
}

impl Layout {
    fn place(&self, r: Rect) -> Rect {
        Rect { x: self.x + r.x * self.k, y: self.y + r.y * self.k, w: r.w * self.k, h: r.h * self.k }
    }
}

/// The places the game's picture may be in a `width` × `height` frame: all of it, and, when the
/// frame isn't 16:9, the 16:9 picture in its middle, as the game draws inside black bars on a
/// 16:10 or 21:9 screen. Both are tried, as a game may also fill a wide screen.
pub fn layouts(width: u32, height: u32) -> Vec<Layout> {
    let (w, h) = (width as f64, height as f64);
    let mut all = vec![Layout { x: 0.0, y: 0.0, k: h / MEASURED }];
    if h > 0.0 && (w / h - 16.0 / 9.0).abs() > 0.02 {
        let (inner_w, inner_h) = if w / h > 16.0 / 9.0 {
            ((h * 16.0 / 9.0).round(), h)
        } else {
            (w, (w * 9.0 / 16.0).round())
        };
        all.push(Layout {
            x: ((w - inner_w) / 2.0).floor(),
            y: ((h - inner_h) / 2.0).floor(),
            k: inner_h / MEASURED,
        });
    }
    all
}

/// Every box the title check reads, for a frame to read back only those.
pub fn title_boxes(layout: Layout) -> Vec<Rect> {
    std::iter::once(TITLE).chain(AROUND_TITLE).map(|r| layout.place(r)).collect()
}

/// Every box the rest of the check reads: each row's score and each survivor's fate.
pub fn row_boxes(layout: Layout) -> Vec<Rect> {
    (0..5).map(|row| score_box(layout, row)).chain((0..4).map(|row| fate_box(layout, row))).collect()
}

fn score_box(layout: Layout, row: usize) -> Rect {
    layout.place(Rect { x: SCORE_X, y: NAME_LINES[row] + SCORE_BELOW, w: SCORE_W, h: SCORE_H })
}

fn fate_box(layout: Layout, row: usize) -> Rect {
    let side = FATE_SIDE;
    layout.place(Rect { x: FATE_X - side / 2.0, y: NAME_LINES[row] - side / 2.0, w: side, h: side })
}

fn is_red([r, g, b]: [u8; 3]) -> bool {
    r >= 60 && r as u32 > 2 * g.max(b) as u32
}

/// Calls `visit` with each pixel of `r`, kept inside the frame.
fn each(px: &impl Pixels, r: Rect, mut visit: impl FnMut([u8; 3])) {
    let (width, height) = px.size();
    let (x0, y0, x1, y1) = r.pixels(width, height);
    for y in y0..y1 {
        for x in x0..x1 {
            visit(px.rgb(x, y));
        }
    }
}

/// The value at the middle of `counts` (of `all` in all), as board.ts finds it.
fn middle(counts: &[u32; 256], all: u32) -> usize {
    let mut seen = 0;
    for (v, n) in counts.iter().enumerate() {
        seen += n;
        if seen * 2 >= all {
            return v;
        }
    }
    256
}

/// How bright the frame is against the measured one, judged by the red title (at most 1); None
/// when there's no title: red letters with narrow gaps in its first 100 px, nothing red round it.
pub fn light_of(px: &impl Pixels, layout: Layout) -> Option<f64> {
    let (width, height) = px.size();
    let (x0, y0, x1, y1) = layout.place(TITLE).pixels(width, height);
    if x1 < x0 + 4 || y1 < y0 + 4 {
        return None;
    }
    let mut reds = [0u32; 256];
    let mut red = 0;
    let mut lettered = 0;
    for x in x0..x1 {
        let mut in_column = 0;
        for y in y0..y1 {
            let p = px.rgb(x, y);
            if is_red(p) {
                in_column += 1;
                reds[p[0] as usize] += 1;
            }
        }
        red += in_column;
        if in_column >= 3 {
            lettered += 1;
        }
    }
    if (lettered as f64) / ((x1 - x0) as f64) < 0.75 {
        return None;
    }
    if AROUND_TITLE.iter().any(|&around| red_share(px, layout.place(around)) > 0.05) {
        return None;
    }
    let mid = middle(&reds, red) as f64;
    if mid < TITLE_RED / 2.0 {
        None
    } else {
        Some((mid / TITLE_RED).min(1.0))
    }
}

fn red_share(px: &impl Pixels, r: Rect) -> f64 {
    let (mut all, mut red) = (0u32, 0u32);
    each(px, r, |p| {
        all += 1;
        if is_red(p) {
            red += 1;
        }
    });
    if all == 0 {
        0.0
    } else {
        red as f64 / all as f64
    }
}

/// Whether player `row` (0–4) shows a score: digits standing out from the rest of their box.
fn scored(px: &impl Pixels, layout: Layout, row: usize, light: f64) -> bool {
    let mut counts = [0u32; 256];
    let mut all = 0;
    each(px, score_box(layout, row), |[r, g, b]| {
        all += 1;
        counts[r.min(g).min(b) as usize] += 1;
    });
    if all == 0 {
        return false;
    }
    let from = (middle(&counts, all) as f64 + SCORE_LIFT * light).ceil() as usize;
    let lifted: u32 = counts.iter().skip(from).sum();
    let share = lifted as f64 / all as f64;
    share > 0.06 && share < 0.45
}

/// Whether a white, icon-sized mark sits in `r`: some of it white, most of it not.
fn marked(px: &impl Pixels, r: Rect, light: f64) -> bool {
    let inner = Rect { x: r.x + r.w / 12.0, y: r.y + r.h / 12.0, w: r.w * 5.0 / 6.0, h: r.h * 5.0 / 6.0 };
    let least = WHITE * light;
    let (mut all, mut white) = (0u32, 0u32);
    each(px, inner, |[r, g, b]| {
        all += 1;
        if r.min(g).min(b) as f64 > least {
            white += 1;
        }
    });
    let share = if all == 0 { 0.0 } else { white as f64 / all as f64 };
    share > 0.05 && share < 0.4
}

/// What the rows show, once the title is there: None unless at least 4 of the 5 rows show a
/// score and at least one survivor has a fate; then which survivors (0–3) have one.
pub fn rows(px: &impl Pixels, layout: Layout, light: f64) -> Option<[bool; 4]> {
    let scores = (0..5).filter(|&row| scored(px, layout, row, light)).count();
    if scores < 4 {
        return None;
    }
    let fates = [0, 1, 2, 3].map(|row| marked(px, fate_box(layout, row), light));
    fates.contains(&true).then_some(fates)
}

/// The end scoreboard's layout in `px`, if it shows one, and which survivors have a fate: the
/// whole check on a whole frame, which `find_in_parts` must agree with.
#[cfg(test)]
pub fn find(px: &impl Pixels) -> Option<(Layout, [bool; 4])> {
    let (width, height) = px.size();
    layouts(width, height)
        .into_iter()
        .find_map(|layout| Some((layout, rows(px, layout, light_of(px, layout)?)?)))
}

/// Parts of a frame, read back alone: the boxes the check reads, and nothing of the rest of the
/// game. Pixels outside every part read as black.
pub struct Regions {
    pub width: u32,
    pub height: u32,
    parts: Vec<Part>,
}

/// A block of a frame: its edges in the frame (x1, y1 just outside) and its pixels, three bytes
/// each, row by row.
struct Part {
    x0: u32,
    y0: u32,
    x1: u32,
    y1: u32,
    rgb: Vec<u8>,
}

impl Regions {
    pub fn new(width: u32, height: u32) -> Self {
        Regions { width, height, parts: Vec::new() }
    }

    /// The whole pixels `r` covers in this frame, to read back; None when it lies outside.
    pub fn span(&self, r: Rect) -> Option<(u32, u32, u32, u32)> {
        let (x0, y0, x1, y1) = r.pixels(self.width, self.height);
        (x1 > x0 && y1 > y0).then_some((x0, y0, x1, y1))
    }

    /// Adds a block read back: `rgb`, three bytes a pixel, for the pixels `span` gave.
    pub fn add(&mut self, (x0, y0, x1, y1): (u32, u32, u32, u32), rgb: Vec<u8>) {
        debug_assert_eq!(rgb.len(), ((x1 - x0) * (y1 - y0) * 3) as usize);
        self.parts.push(Part { x0, y0, x1, y1, rgb });
    }
}

impl Pixels for Regions {
    fn size(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    fn rgb(&self, x: u32, y: u32) -> [u8; 3] {
        let Some(p) = self.parts.iter().find(|p| x >= p.x0 && x < p.x1 && y >= p.y0 && y < p.y1)
        else {
            debug_assert!(false, "({x}, {y}) wasn't read back");
            return [0, 0, 0];
        };
        let o = (((y - p.y0) * (p.x1 - p.x0) + (x - p.x0)) * 3) as usize;
        [p.rgb[o], p.rgb[o + 1], p.rgb[o + 2]]
    }
}

/// Looks for the end scoreboard reading only parts of a frame, as the watcher does: the title's
/// boxes for every place the game may be, then, where a title is, that layout's rows. `read`
/// fills in the parts for a batch of boxes, read back together.
pub fn find_in_parts(
    width: u32,
    height: u32,
    mut read: impl FnMut(&mut Regions, &[Rect]),
) -> Option<(Layout, [bool; 4])> {
    let mut regions = Regions::new(width, height);
    for layout in layouts(width, height) {
        read(&mut regions, &title_boxes(layout));
        let Some(light) = light_of(&regions, layout) else { continue };
        read(&mut regions, &row_boxes(layout));
        if let Some(rows) = rows(&regions, layout, light) {
            return Some((layout, rows));
        }
    }
    None
}

/// Where the names start, right of the fate icons, and how far above and below each name line
/// they reach (they're about 15 high each way, as taken; the scores start 50 below).
const NAMES_X: f64 = FATE_X + FATE_SIDE / 2.0 + 4.0;
const NAMES_REACH: f64 = 24.0;

/// Blacks out every player's name on the left of a scoreboard (RGBA, `width` across, laid out at
/// scale `k` from its top left corner), so a kept picture names nobody. The title, the fates and
/// the scores stay, to read it again.
pub fn hide_names(rgba: &mut [u8], width: u32, height: u32, k: f64) {
    for line in NAME_LINES {
        let band = Rect {
            x: NAMES_X * k,
            y: (line - NAMES_REACH) * k,
            w: width as f64 - NAMES_X * k,
            h: 2.0 * NAMES_REACH * k,
        };
        let (x0, y0, x1, y1) = band.pixels(width, height);
        for y in y0..y1 {
            let row = (y * width) as usize * 4;
            let pixels = &mut rgba[row + x0 as usize * 4..row + x1 as usize * 4];
            for [r, g, b, _] in pixels.as_chunks_mut::<4>().0 {
                (*r, *g, *b) = (0, 0, 0);
            }
        }
    }
}

/// A whole frame held in memory, four bytes a pixel: the fixtures, in the tests.
#[cfg(test)]
pub struct Image {
    pub width: u32,
    pub height: u32,
    /// Red, green, blue and alpha, row by row.
    pub rgba: Vec<u8>,
}

#[cfg(test)]
impl Pixels for Image {
    fn size(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    fn rgb(&self, x: u32, y: u32) -> [u8; 3] {
        let o = (y as usize * self.width as usize + x as usize) * 4;
        [self.rgba[o], self.rgba[o + 1], self.rgba[o + 2]]
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::path::PathBuf;

    fn fixtures() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../packages/scoreboard/fixtures")
    }

    /// A drawn board from packages/scoreboard/fixtures.
    pub(crate) fn open(name: &str) -> Image {
        let file = std::fs::File::open(fixtures().join(name)).expect("a fixture is missing");
        let mut decoder = png::Decoder::new(std::io::BufReader::new(file));
        decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::ALPHA);
        let mut reader = decoder.read_info().unwrap();
        let mut rgba = vec![0; reader.output_buffer_size().unwrap()];
        let info = reader.next_frame(&mut rgba).unwrap();
        assert_eq!(info.color_type, png::ColorType::Rgba, "{name}");
        rgba.truncate(info.buffer_size());
        Image { width: info.width, height: info.height, rgba }
    }

    /// The same answers as board.ts on every drawn board: found or not, and the marked rows.
    #[test]
    fn agrees_with_the_site_on_the_fixtures() {
        let text = std::fs::read_to_string(fixtures().join("expected.json")).unwrap();
        let expected: serde_json::Value = serde_json::from_str(&text).unwrap();
        let cases = expected["cases"].as_array().unwrap();
        assert!(cases.len() >= 8, "too few fixtures");
        for case in cases {
            let name = case["file"].as_str().unwrap();
            let image = open(name);
            let found = find(&image);
            let want: Option<Vec<bool>> = case["marked"].as_array().map(|rows| {
                rows.iter().map(|v| v.as_bool().unwrap()).collect()
            });
            assert_eq!(found.map(|(_, rows)| rows.to_vec()), want, "{name}");
        }
    }

    /// Reading only the boxes gives the same answers as the whole frame: nothing read is missed.
    #[test]
    fn reads_the_same_from_parts_alone() {
        let text = std::fs::read_to_string(fixtures().join("expected.json")).unwrap();
        let expected: serde_json::Value = serde_json::from_str(&text).unwrap();
        for case in expected["cases"].as_array().unwrap() {
            let name = case["file"].as_str().unwrap();
            let image = open(name);
            let mut reads = 0;
            let parts = find_in_parts(image.width, image.height, |regions, boxes| {
                for &r in boxes {
                    reads += 1;
                    let Some(span @ (x0, y0, x1, y1)) = regions.span(r) else { continue };
                    let mut rgb = Vec::new();
                    for y in y0..y1 {
                        for x in x0..x1 {
                            rgb.extend(image.rgb(x, y));
                        }
                    }
                    regions.add(span, rgb);
                }
            });
            assert_eq!(parts, find(&image), "{name}");
            assert!(reads <= 2 * 4 + 9, "{name}: {reads} boxes read");
        }
    }

    /// Names hidden, the picture still reads as the same scoreboard: the bands miss the title,
    /// the fates and the scores.
    #[test]
    fn hides_the_names_but_not_the_board() {
        for name in ["four-fates.png", "three-fates.png"] {
            let mut image = open(name);
            let before = find(&image);
            let k = image.height as f64 / MEASURED;
            hide_names(&mut image.rgba, image.width, image.height, k);
            assert_eq!(find(&image), before, "{name}");
            // Where the first name is drawn, at 720 high: x 162–400 on the line at y 198.
            for x in [165, 280, 400, 520] {
                assert_eq!(image.rgb(x, 198), [0, 0, 0], "{name} at {x}");
            }
            // The scores below are left.
            assert_ne!(image.rgb(475, 231), [0, 0, 0], "{name}");
        }
    }

    #[test]
    fn tries_the_middle_of_a_wide_frame() {
        assert_eq!(layouts(2560, 1440), vec![Layout { x: 0.0, y: 0.0, k: 1.0 }]);
        let wide = layouts(3440, 1440);
        assert_eq!(wide[1], Layout { x: 440.0, y: 0.0, k: 1.0 });
        let tall = layouts(1920, 1200);
        assert_eq!(tall[1], Layout { x: 0.0, y: 60.0, k: 0.75 });
    }

    #[test]
    fn rounds_as_javascript_does() {
        let r = Rect { x: 2.5, y: -3.0, w: 1.0, h: 10.0 };
        assert_eq!(r.pixels(100, 5), (3, 0, 4, 5));
    }
}
