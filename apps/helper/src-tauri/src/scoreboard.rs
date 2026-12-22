//! Whether a frame of the game shows the end scoreboard, for the watcher: the check in
//! packages/scoreboard/src/board.ts, step for step, so the watcher needn't send frames to the
//! window to ask. Both are held to the same answers on drawn boards
//! (packages/scoreboard/fixtures, made by `pnpm --filter @fogroll/scoreboard fixtures`): change
//! one, change the other, and make the fixtures again. What the rows say, down to which is the
//! player's own, only the window reads.
//!
//! Only the end scoreboard is ever looked for: nothing here reads the match itself.

use std::ops::RangeInclusive;

/// The size of the picture the layout is measured on, with the game's menus at 100%.
const MEASURED: (f64, f64) = (2560.0, 1440.0);
/// The menu sizes tried, in percent: the player's own setting, which a picture doesn't say.
const SIZES: RangeInclusive<u32> = 65..=105;
/// How much of the game's picture the window reads, from its left edge, as a share of its height.
pub const KEEP: f64 = 1296.0 / MEASURED.1;
/// Each player's name line, from the vertical middle of the game's picture; the killer's is last.
const NAME_LINES: [f64; 5] = [-381.0, -220.0, -59.0, 101.0, 262.0];
/// The fate icon: centred on the name line, this far across, in a box this wide.
const FATE_X: f64 = 341.0;
const FATE_SIDE: f64 = 56.5;
/// The start of the red title: its first 118 px, which any language's title fills.
const TITLE: Rect = Rect { x: 129.0, y: 179.0, w: 118.0, h: 45.0 };
/// Beside the title, where the end screens have no red: left of it, above and below.
const AROUND_TITLE: [Rect; 3] = [
    Rect { x: 70.0, y: 179.0, w: 48.0, h: 45.0 },
    Rect { x: 129.0, y: 132.0, w: 118.0, h: 40.0 },
    Rect { x: 129.0, y: 235.0, w: 118.0, h: 38.0 },
];
/// The title's middle red, as taken.
const TITLE_RED: f64 = 204.0;
/// Each player's score, down from their name line; where its last digit is, and the empty space
/// right of it.
const SCORE: Rect = Rect { x: 1106.0, y: 59.0, w: 106.0, h: 40.0 };
const LAST_DIGIT: Rect = Rect { x: 1188.0, y: 61.0, w: 14.0, h: 34.0 };
const PAST_SCORE: Rect = Rect { x: 1204.0, y: 61.0, w: 22.0, h: 34.0 };
/// How far a digit's pixels are from the row behind it towards white.
const SCORE_LIFT: f64 = 0.25;
/// The least the five scores must end where scores do, added up.
const LEAST_ENDS: f64 = 1.0;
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

/// Whole pixels of a frame: x0, y0, x1, y1 (x1 and y1 just outside).
pub type Span = (u32, u32, u32, u32);

impl Rect {
    /// The whole pixels the box covers, kept inside a `width` × `height` frame. Rounded as
    /// JavaScript's Math.round does, as board.ts is.
    pub fn pixels(&self, width: u32, height: u32) -> Span {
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

/// Where the scoreboard is drawn in a frame.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Layout {
    /// The game's picture: all of the frame, or what's inside black bars.
    pub area: Rect,
    /// The game's menu size, in percent.
    pub size: u32,
    /// How many of the frame's pixels a measured one is.
    pub k: f64,
}

impl Layout {
    fn new(area: Rect, size: u32) -> Layout {
        let fitted = (area.w / MEASURED.0).min(area.h / MEASURED.1);
        Layout { area, size, k: fitted * size as f64 / 100.0 }
    }

    /// `r` as drawn, measured from the top left corner, as the title is.
    fn by_corner(&self, r: Rect) -> Rect {
        let (Rect { x, y, .. }, k) = (self.area, self.k);
        Rect { x: x + r.x * k, y: y + r.y * k, w: r.w * k, h: r.h * k }
    }

    /// `r` as drawn, measured from the left edge and the vertical middle, as the rows are.
    fn by_middle(&self, r: Rect) -> Rect {
        let (Rect { x, y, h, .. }, k) = (self.area, self.k);
        Rect { x: x + r.x * k, y: y + h / 2.0 + r.y * k, w: r.w * k, h: r.h * k }
    }

    /// `part` of player `row`'s (0–4) score: all of it, or where it ends.
    fn score_box(&self, row: usize, part: Rect) -> Rect {
        self.by_middle(Rect { y: NAME_LINES[row] + part.y, ..part })
    }

    /// The box survivor `row`'s (0–3) fate icon sits in.
    fn fate_box(&self, row: usize) -> Rect {
        let half = FATE_SIDE / 2.0;
        let (x, y) = (FATE_X - half, NAME_LINES[row] - half);
        self.by_middle(Rect { x, y, w: FATE_SIDE, h: FATE_SIDE })
    }
}

/// The places the game's picture may be in a `width` × `height` frame: all of it, and, when the
/// frame isn't 16:9, the 16:9 picture in its middle, as the game draws inside black bars on a
/// 16:10 or 21:9 screen. Both are tried, as a game may also fill the whole screen.
fn areas(width: u32, height: u32) -> Vec<Rect> {
    let (w, h) = (width as f64, height as f64);
    let mut all = vec![Rect { x: 0.0, y: 0.0, w, h }];
    if h > 0.0 && (w / h - 16.0 / 9.0).abs() > 0.02 {
        let (inner_w, inner_h) = if w / h > 16.0 / 9.0 {
            ((h * 16.0 / 9.0).round(), h)
        } else {
            (w, (w * 9.0 / 16.0).round())
        };
        let (x, y) = (((w - inner_w) / 2.0).floor(), ((h - inner_h) / 2.0).floor());
        all.push(Rect { x, y, w: inner_w, h: inner_h });
    }
    all
}

/// The game at `area` in a frame, laid out at each menu size.
fn layouts(area: Rect) -> impl Iterator<Item = Layout> {
    SIZES.map(move |size| Layout::new(area, size))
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

/// The share of `r`'s pixels that `is` true of; 0 for a box outside the frame.
fn share_of(px: &impl Pixels, r: Rect, is: impl Fn([u8; 3]) -> bool) -> f64 {
    let (mut all, mut some) = (0u32, 0u32);
    each(px, r, |p| {
        all += 1;
        if is(p) {
            some += 1;
        }
    });
    if all == 0 {
        0.0
    } else {
        some as f64 / all as f64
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
/// when there's no title: red letters with narrow gaps at its start, nothing red round it.
fn light_of(px: &impl Pixels, layout: Layout) -> Option<f64> {
    let (width, height) = px.size();
    let (x0, y0, x1, y1) = layout.by_corner(TITLE).pixels(width, height);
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
    if AROUND_TITLE.iter().any(|&around| share_of(px, layout.by_corner(around), is_red) > 0.05) {
        return None;
    }
    let mid = middle(&reds, red) as f64;
    if mid < TITLE_RED / 2.0 {
        None
    } else {
        Some((mid / TITLE_RED).min(1.0))
    }
}

/// The layouts a title shows at with the game at `area`, and how bright the frame is by it.
fn titled(px: &impl Pixels, area: Rect) -> Vec<(Layout, f64)> {
    layouts(area).filter_map(|layout| Some((layout, light_of(px, layout)?))).collect()
}

/// A player's score as it looks at one layout.
struct Score {
    /// Whether digits stand out from the rest of the box.
    shown: bool,
    /// How well it ends where scores do: the digit in the last one's place, less any past it.
    ends: f64,
}

/// Player `row`'s (0–4) score, judged against its box's own middle.
fn score_at(px: &impl Pixels, layout: Layout, row: usize, light: f64) -> Score {
    let mut counts = [0u32; 256];
    let mut all = 0;
    each(px, layout.score_box(row, SCORE), |[r, g, b]| {
        all += 1;
        counts[r.min(g).min(b) as usize] += 1;
    });
    if all == 0 {
        return Score { shown: false, ends: 0.0 };
    }
    let mid = middle(&counts, all) as f64;
    let to_white = (255.0 * light - mid).max(1.0);
    let from = (mid + SCORE_LIFT * to_white).ceil();
    let lifted: u32 = counts.iter().skip(from as usize).sum();
    let share = lifted as f64 / all as f64;
    let digits = |part| {
        share_of(px, layout.score_box(row, part), |[r, g, b]| r.min(g).min(b) as f64 >= from)
    };
    Score { shown: share > 0.06 && share < 0.45, ends: digits(LAST_DIGIT) - digits(PAST_SCORE) }
}

/// Whether a white, icon-sized mark sits in `r`: some of it white, most of it not.
fn marked(px: &impl Pixels, r: Rect, light: f64) -> bool {
    let inner = Rect { x: r.x + r.w / 12.0, y: r.y + r.h / 12.0, w: r.w * 5.0 / 6.0, h: r.h * 5.0 / 6.0 };
    let least = WHITE * light;
    let share = share_of(px, inner, |[r, g, b]| r.min(g).min(b) as f64 > least);
    share > 0.05 && share < 0.4
}

/// The end scoreboard at the one of `titled` its scores fit best, and which survivors (0–3) have a
/// fate. None unless the scores end where they should, at least 4 of the 5 rows show one and at
/// least one survivor has a fate.
fn board(px: &impl Pixels, titled: &[(Layout, f64)]) -> Option<(Layout, [bool; 4])> {
    let mut best = None;
    let mut most = LEAST_ENDS;
    for &(layout, light) in titled {
        let scores = [0, 1, 2, 3, 4].map(|row| score_at(px, layout, row, light));
        let ends: f64 = scores.iter().map(|score| score.ends).sum();
        if ends > most {
            most = ends;
            best = Some((layout, light, scores));
        }
    }
    let (layout, light, scores) = best?;
    if scores.iter().filter(|score| score.shown).count() < 4 {
        return None;
    }
    let fates = [0, 1, 2, 3].map(|row| marked(px, layout.fate_box(row), light));
    fates.contains(&true).then_some((layout, fates))
}

/// The end scoreboard's layout in `px`, if it shows one, and which survivors have a fate: the
/// whole check on a whole frame, which `find_in_parts` must agree with.
#[cfg(test)]
pub fn find(px: &impl Pixels) -> Option<(Layout, [bool; 4])> {
    let (width, height) = px.size();
    areas(width, height).into_iter().find_map(|area| board(px, &titled(px, area)))
}

/// Parts of a frame, read back alone: the boxes the check reads, and nothing of the rest of the
/// game. Pixels outside every part read as black.
pub struct Regions {
    pub width: u32,
    pub height: u32,
    parts: Vec<Part>,
}

/// A block of a frame: where it is, and its pixels, three bytes each, row by row.
struct Part {
    span: Span,
    rgb: Vec<u8>,
}

impl Regions {
    pub fn new(width: u32, height: u32) -> Self {
        Regions { width, height, parts: Vec::new() }
    }

    /// Adds a block read back: `rgb`, three bytes a pixel, for the pixels of `span`.
    pub fn add(&mut self, span: Span, rgb: Vec<u8>) {
        let (x0, y0, x1, y1) = span;
        debug_assert_eq!(rgb.len(), ((x1 - x0) * (y1 - y0) * 3) as usize);
        self.parts.push(Part { span, rgb });
    }

    /// The one block round all of `boxes`; None when they lie outside the frame.
    fn around(&self, boxes: impl Iterator<Item = Rect>) -> Option<Span> {
        boxes
            .map(|r| r.pixels(self.width, self.height))
            .filter(|&(x0, y0, x1, y1)| x1 > x0 && y1 > y0)
            .reduce(|a, b| (a.0.min(b.0), a.1.min(b.1), a.2.max(b.2), a.3.max(b.3)))
    }
}

impl Pixels for Regions {
    fn size(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    fn rgb(&self, x: u32, y: u32) -> [u8; 3] {
        let holds = |&&Part { span: (x0, y0, x1, y1), .. }: &&Part| {
            x >= x0 && x < x1 && y >= y0 && y < y1
        };
        let Some(Part { span: (x0, y0, x1, _), rgb }) = self.parts.iter().find(holds) else {
            debug_assert!(false, "({x}, {y}) wasn't read back");
            return [0, 0, 0];
        };
        let o = (((y - y0) * (x1 - x0) + (x - x0)) * 3) as usize;
        [rgb[o], rgb[o + 1], rgb[o + 2]]
    }
}

/// Looks for the end scoreboard reading only parts of a frame, as the watcher does: a block round
/// where the title may be, then, where a title is, one round each score and fate. `read` fills in
/// the parts for a batch of blocks, read back together.
pub fn find_in_parts(
    width: u32,
    height: u32,
    mut read: impl FnMut(&mut Regions, &[Span]),
) -> Option<(Layout, [bool; 4])> {
    let mut regions = Regions::new(width, height);
    for area in areas(width, height) {
        let boxes = std::iter::once(TITLE).chain(AROUND_TITLE);
        let title = layouts(area).flat_map(|layout| boxes.clone().map(move |r| layout.by_corner(r)));
        let Some(title) = regions.around(title) else { continue };
        read(&mut regions, &[title]);
        let titled = titled(&regions, area);
        if titled.is_empty() {
            continue;
        }
        let scores = (0..5).map(|row| {
            regions.around(titled.iter().flat_map(|(layout, _)| {
                [SCORE, LAST_DIGIT, PAST_SCORE].map(|part| layout.score_box(row, part))
            }))
        });
        let fates =
            (0..4).map(|row| regions.around(titled.iter().map(|(layout, _)| layout.fate_box(row))));
        let rows: Vec<Span> = scores.chain(fates).flatten().collect();
        read(&mut regions, &rows);
        if let Some(found) = board(&regions, &titled) {
            return Some(found);
        }
    }
    None
}

/// The left of the game's picture as the scoreboard showed, for the window to read the fates from.
/// The game's picture starts at its top left corner and is `height` tall.
#[derive(Clone)]
pub struct Strip {
    pub width: u32,
    pub height: u32,
    /// How wide the game's whole picture is: the window works the menu size out from it.
    pub across: u32,
    /// Red, green, blue and alpha, row by row.
    pub rgba: Vec<u8>,
}

/// Where the names start, right of the fate icons, and how far above and below each name line
/// they reach (they're about 18 high each way, as taken; the scores start 59 below).
const NAMES_X: f64 = 374.0;
const NAMES_REACH: f64 = 28.0;

/// Blacks out every player's name on `strip`, laid out at scale `k`, and all that's right of the
/// scores, so a kept picture names nobody. The title, the fates and the scores stay, to read it
/// again.
pub fn hide_names(strip: &mut Strip, k: f64) {
    let (width, height) = (strip.width, strip.height);
    let (w, h) = (width as f64, height as f64);
    let names = NAME_LINES.map(|line| Rect {
        x: NAMES_X * k,
        y: h / 2.0 + (line - NAMES_REACH) * k,
        w,
        h: 2.0 * NAMES_REACH * k,
    });
    let past = Rect { x: (PAST_SCORE.x + PAST_SCORE.w) * k, y: 0.0, w, h };
    for hidden in names.into_iter().chain([past]) {
        let (x0, y0, x1, y1) = hidden.pixels(width, height);
        for y in y0..y1 {
            let row = (y * width) as usize * 4;
            let pixels = &mut strip.rgba[row + x0 as usize * 4..row + x1 as usize * 4];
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

    /// A board's menu size and marked rows, or nothing when it isn't one.
    type Answer = Option<(u32, Vec<bool>)>;

    /// What the site makes of every drawn board.
    fn cases() -> Vec<(String, Answer)> {
        let text = std::fs::read_to_string(fixtures().join("expected.json")).unwrap();
        let expected: serde_json::Value = serde_json::from_str(&text).unwrap();
        let cases = expected["cases"].as_array().unwrap();
        assert!(cases.len() >= 12, "too few fixtures");
        let each = cases.iter().map(|case| {
            let marked = case["marked"].as_array().map(|rows| {
                let size = case["size"].as_u64().unwrap() as u32;
                (size, rows.iter().map(|v| v.as_bool().unwrap()).collect())
            });
            (case["file"].as_str().unwrap().to_owned(), marked)
        });
        each.collect()
    }

    /// The same answers as board.ts on every drawn board.
    #[test]
    fn agrees_with_the_site_on_the_fixtures() {
        for (name, want) in cases() {
            let found = find(&open(&name)).map(|(layout, rows)| (layout.size, rows.to_vec()));
            assert_eq!(found, want, "{name}");
        }
    }

    /// Reading only the parts gives the same answers as the whole frame, so nothing read is
    /// missed; and they're a small share of it, smaller still while there's no title.
    #[test]
    fn reads_the_same_from_parts_alone() {
        for (name, _) in cases() {
            let image = open(&name);
            let (mut batches, mut pixels) = (0, 0);
            let parts = find_in_parts(image.width, image.height, |regions, spans| {
                batches += 1;
                for &span in spans {
                    let (x0, y0, x1, y1) = span;
                    let mut rgb = Vec::new();
                    for y in y0..y1 {
                        for x in x0..x1 {
                            rgb.extend(image.rgb(x, y));
                        }
                    }
                    pixels += (x1 - x0) * (y1 - y0);
                    regions.add(span, rgb);
                }
            });
            assert_eq!(parts, find(&image), "{name}");
            assert!(batches <= 4, "{name}: read {batches} times");
            let whole = image.width * image.height;
            let most = if name == "no-title.png" { whole / 80 } else { whole / 8 };
            assert!(pixels <= most, "{name}: read {pixels} of {whole}");
        }
    }

    /// Names hidden, the picture still reads as the same scoreboard: the bands miss the title,
    /// the fates and the scores.
    #[test]
    fn hides_the_names_but_not_the_board() {
        for name in ["four-fates.png", "small-menus.png"] {
            let image = open(name);
            let before = find(&image);
            let k = before.unwrap().0.k;
            let Image { width, height, rgba } = image;
            let mut strip = Strip { width, height, across: width, rgba };
            hide_names(&mut strip, k);
            let hidden = Image { width, height, rgba: strip.rgba };
            assert_eq!(find(&hidden), before, "{name}");
            // Each name's line, from right of the fate icon.
            let at = |x: f64, y: f64| hidden.rgb((x * k) as u32, (360.0 + y * k) as u32);
            for line in NAME_LINES {
                for x in [376.0, 700.0, 1200.0] {
                    assert_eq!(at(x, line), [0, 0, 0], "{name} at {x}, {line}");
                }
                // The score below is left, and past it nothing is.
                assert_ne!(at(1195.0, line + 70.0), [0, 0, 0], "{name}");
                assert_eq!(at(1240.0, line + 70.0), [0, 0, 0], "{name}");
            }
        }
    }

    #[test]
    fn tries_the_middle_of_a_wide_frame() {
        let whole = |w, h| Rect { x: 0.0, y: 0.0, w, h };
        assert_eq!(areas(2560, 1440), vec![whole(2560.0, 1440.0)]);
        let middle = Rect { x: 440.0, ..whole(2560.0, 1440.0) };
        assert_eq!(areas(3440, 1440), vec![whole(3440.0, 1440.0), middle]);
        let middle = Rect { y: 60.0, ..whole(1920.0, 1080.0) };
        assert_eq!(areas(1920, 1200), vec![whole(1920.0, 1200.0), middle]);
    }

    #[test]
    fn rounds_as_javascript_does() {
        let r = Rect { x: 2.5, y: -3.0, w: 1.0, h: 10.0 };
        assert_eq!(r.pixels(100, 5), (3, 0, 4, 5));
    }
}
